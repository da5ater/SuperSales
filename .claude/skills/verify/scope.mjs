// Picks the verify steps a change can affect (`verify.mjs --changed`). The data lives in scope-map.mjs; this file
// only matches changed paths against it, so a new feature adds a map row and no code.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const ALL = '*';

// A glob as a RegExp: `**` crosses folders, `*` and `?` stay inside one, `{a,b}` is a choice (empty allowed).
export const globToRegExp = (glob) => {
  const part = (g) =>
    g
      .split(/(\*\*\/?|\*|\?)/)
      .map((t) => (t === '**/' ? '(?:.*/)?' : t === '**' ? '.*' : t === '*' ? '[^/]*' : t === '?' ? '[^/]' : t.replace(/[.+^$()|[\]\\]/g, '\\$&')))
      .join('');
  return new RegExp('^' + glob.split(/(\{[^}]*\})/).map((p) => (p.startsWith('{') ? `(?:${p.slice(1, -1).split(',').map(part).join('|')})` : part(p))).join('') + '$');
};

// The files a change touches: `<base>...HEAD` plus uncommitted work, or exactly the range when `base` has `..`.
// core.quotepath=off: git would print a non-ASCII path (an Arabic note name) quoted and escaped, which no row matches.
export const changedFiles = (base, git = (args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { encoding: 'utf8' })) => {
  const lines = (out) => out.split('\n').filter(Boolean);
  if (base.includes('..')) return lines(git(['diff', '--name-only', '--no-renames', base]));
  return [...new Set([
    ...lines(git(['diff', '--name-only', '--no-renames', `${base}...HEAD`])),
    ...lines(git(['diff', '--name-only', '--no-renames', 'HEAD'])),
    ...lines(git(['ls-files', '--others', '--exclude-standard'])),
  ])].sort();
};

// Lines of verify.mjs that only register a step module: its import, its `xSteps({...})` call, its entry in GROUPS (or
// `...group,` in the older flat list) and the failure-cleanup list. Registering a module cannot change what another group does.
const REGISTRATION = [
  /^\s*$/,
  /^import \{[^}]*\} from '\.\/[\w-]+\.mjs';$/,
  /^const \w+ = \w+Steps\(\{[^}]*\}\);$/,
  /^  (?:'[\w-]+'|\w+)(?:: \w+)?,$/,
  /^  \.\.\.\w+,$/,
  /^\s*for \(const steps of \[[\w, ]*\]\) \{$/,
];
export const onlyRegisters = (diff) =>
  diff.split('\n').filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l)).every((l) => REGISTRATION.some((re) => re.test(l.slice(1))));

// A diff with no removed line: new constants or declarations only, nothing existing rewritten.
export const onlyAdds = (diff) => !diff.split('\n').some((l) => /^-(?!--)/.test(l));

// What the git history says about a changed file, for rows that carve out a harmless kind of change: a JSON file
// whose only change is some keys (the app's version bump), and verify.mjs when it only registers step modules.
export const fileChecks = (base, git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 })) => {
  const range = base.includes('..');
  const [from, to = 'HEAD'] = range ? base.split(/\.{2,3}/) : [base];
  const before = git(['merge-base', from, to]).trim();
  const diff = (file) => git(['diff', '-U0', ...(range ? [base] : [before]), '--', file]);
  return {
    sameIgnoring(file, ignoreKeys) {
      try {
        const strip = (text) => { const json = JSON.parse(text); for (const k of ignoreKeys) delete json[k]; return JSON.stringify(json); };
        const newer = range ? git(['show', `${to}:${file}`]) : readFileSync(file, 'utf8');
        return strip(git(['show', `${before}:${file}`])) === strip(newer);
      } catch { return false; }
    },
    onlyRegisters: (file) => onlyRegisters(diff(file)),
    onlyAdds: (file) => onlyAdds(diff(file)),
  };
};

// What to run for `files`: each file's first matching rule gives its groups; no rule or a rule of ALL means the
// full pass. A rule with `adds` (a step module's own `scope`, groups.mjs) is not a first match: every one that
// matches adds its groups to the file's. Returns { full: { file, why } | null, mapped: [{ file, groups, why }], groups: [name] }.
export const selectGroups = (files, rules, checks = {}) => {
  const compiled = rules.map((rule) => ({ ...rule, re: globToRegExp(rule.glob) }));
  const mapped = [];
  const unresolved = [];
  for (const file of files) {
    const added = compiled.filter((r) => r.adds && r.re.test(file));
    if (added.length) mapped.push({ file, groups: [...new Set(added.flatMap((r) => r.groups))], why: added.map((r) => r.why).join('; ') });
    const rule = compiled.find((r) => !r.adds && r.re.test(file));
    if (!rule && added.length) continue;
    if (!rule) {
      unresolved.push({ file, why: 'unmapped' });
      continue;
    }
    if (rule.ignoreKeys && checks.sameIgnoring?.(file, rule.ignoreKeys)) {
      mapped.push({ file, groups: [], why: `only ${rule.ignoreKeys.join(', ')} changed` });
      continue;
    }
    if (rule.additiveOnly && checks.onlyAdds?.(file)) {
      mapped.push({ file, groups: [], why: 'only adds lines; what uses an addition maps on its own row' });
      continue;
    }
    if (rule.registersOnly && checks.onlyRegisters?.(file)) {
      mapped.push({ file, groups: [], why: 'only registers step modules; each module maps on its own row' });
      continue;
    }
    if (rule.groups.includes(ALL)) {
      unresolved.push({ file, why: `shared (${rule.why})` });
      continue;
    }
    mapped.push({ file, groups: rule.groups, why: rule.why });
  }
  const groups = [...new Set(mapped.flatMap((m) => m.groups))];
  return unresolved.length ? { full: unresolved[0], unresolved, mapped, groups } : { full: null, mapped, groups };
};

// The steps of `groups` in list order, with `sign-in` always first; a step carries its group.
export const stepsFor = (steps, groups, signIn = 'sign-in') =>
  steps.filter((s) => s.name === signIn || groups.includes(s.group)).map((s) => s.name);

export const describePlan = (selection, base) => {
  const lines = [];
  if (selection.full) {
    for (const { file, why } of selection.unresolved ?? [selection.full]) lines.push(`review scope: ${file} is ${why}`);
    lines.push(`known groups (incomplete): ${selection.groups.join(', ') || 'none'}`);
    return lines;
  }
  lines.push(`changed vs ${base}: ${selection.mapped.length} file(s)`);
  for (const m of selection.mapped) lines.push(`  ${m.file} -> ${m.groups.length ? m.groups.join(', ') : '(no step)'}  [${m.why}]`);
  lines.push(selection.groups.length ? `groups: ${selection.groups.join(', ')}` : 'no step group is affected: running sign-in only');
  return lines;
};

// The two parents of a merge commit: the piece before the merge, then what was merged in (develop).
export const mergeParents = (merge, git = (args) => execFileSync('git', args, { encoding: 'utf8' })) => {
  const [, ...parents] = git(['rev-list', '--parents', '-n', '1', merge]).trim().split(' ');
  if (parents.length !== 2) throw new Error(`${merge} is not a merge of two parents; --after-base-merge takes the commit that merged develop in`);
  return parents;
};

// The groups both selections can affect, as a selection: the full pass only when both sides need it.
export const overlap = (piece, brought, allGroups) => {
  if (piece.full && brought.full) return { full: piece.full, mapped: [], groups: [] };
  const groupsOf = (selection) => (selection.full ? allGroups : selection.groups);
  return { full: null, mapped: [], groups: groupsOf(piece).filter((g) => groupsOf(brought).includes(g)) };
};
