// Checks scope-map.mjs against the code, with no stack: node --test .claude/skills/verify/scope.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MODULES } from './groups.mjs';
import { RULES } from './scope-map.mjs';
import { ALL, changedFiles, globToRegExp, mergeParents, onlyAdds, onlyRegisters, overlap, selectGroups, stepsFor } from './scope.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean);
const GROUP_NAMES = ['people', ...MODULES.map((m) => m.name)];

// jobs/api.ts and jobs/deal-money.ts take only the Amount type and the FOREIGN constant from jobs/match.ts. Following
// that edge would make every edit of the match job a full pass; an edit of those two is for the full pass before merge.
const TYPE_ONLY = new Set([
  'packages/twenty-apps/alameen/src/jobs/api.ts packages/twenty-apps/alameen/src/jobs/match.ts',
  'packages/twenty-apps/alameen/src/jobs/deal-money.ts packages/twenty-apps/alameen/src/jobs/match.ts',
]);

const groupsOf = (file) => {
  const s = selectGroups([file], RULES);
  return s.full ? (s.full.why === 'unmapped' ? null : ALL) : s.groups;
};
const covers = (big, small) => big === ALL || (big !== null && small !== ALL && small.every((g) => big.includes(g)));

test('every group a row names exists', () => {
  assert.ok(GROUP_NAMES.length >= 17, `read ${GROUP_NAMES.join(', ')}`);
  for (const rule of RULES) {
    for (const group of rule.groups) assert.ok(group === ALL || GROUP_NAMES.includes(group), `${rule.glob} names unknown group ${group}`);
  }
});

test('every row matches a file', () => {
  for (const rule of RULES.filter((r) => !r.optional)) {
    const re = globToRegExp(rule.glob);
    assert.ok(tracked.some((f) => re.test(f)), `dead row: ${rule.glob}`);
  }
});

test('every file of the app and the verify skill is mapped', () => {
  const unmapped = tracked.filter((f) => /^(packages\/twenty-apps\/alameen|\.claude\/skills\/verify)\//.test(f) && groupsOf(f) === null);
  assert.deepEqual(unmapped, []);
});

// A file that imports another can reach every group its importee reaches: a change to the importee must run them.
test('an imported file runs every group of the files that import it', () => {
  const edges = [];
  for (const file of tracked) {
    const app = file.startsWith('packages/twenty-apps/alameen/src/') && /\.tsx?$/.test(file);
    const verify = /^\.claude\/skills\/verify\/[^/]+\.mjs$/.test(file);
    // verify.mjs only collects the step files and scope*.mjs only pick them; a module file declares the manifest's
    // pieces, so what it imports changes only that piece (scope-map.mjs says why each row is as wide as it is).
    if (!(app || verify) || /__tests__|\.test\.|\.spec\.|verify\.mjs$|scope(-map)?\.mjs$|command-center\/(modules\/|registry)/.test(file)) continue;
    const declares = (f) => /\/(objects|fields|views|indexes|page-layouts|navigation-menu-items)\//.test(f);
    for (const m of readFileSync(join(ROOT, file), 'utf8').matchAll(/from '((?:src\/|\.\/)[^']+)'/g)) {
      const target = m[1].startsWith('src/') ? `packages/twenty-apps/alameen/${m[1]}` : normalize(join(dirname(file), m[1]));
      const real = tracked.find((f) => f === target || /\.(tsx?|mjs)$/.test(f) && f.replace(/\.(tsx?|mjs)$/, '') === target);
      // Two declarations of the schema (a page naming a view, an object naming a field) are observed through the
      // objects and pages the steps open, which the rows give; the check is for what runs: jobs, functions, queue.
      if (real && !(declares(file) && declares(real)) && !TYPE_ONLY.has(`${file} ${real}`)) edges.push([file, real]);
    }
  }
  assert.ok(edges.length > 200, `read ${edges.length} imports`);
  const wrong = edges.filter(([from, to]) => !covers(groupsOf(to), groupsOf(from)));
  assert.deepEqual(wrong.map(([from, to]) => `${to} (${groupsOf(to)}) is imported by ${from} (${groupsOf(from)})`), []);
});

test('a path with no row, or a shared one, means the full pass', () => {
  assert.equal(selectGroups(['packages/twenty-server/src/x.ts'], RULES).full.why, 'unmapped');
  assert.equal(selectGroups(['packages/twenty-front/src/x.ts'], RULES).full.why, 'unmapped');
  assert.match(selectGroups(['packages/twenty-apps/alameen/package.json'], RULES).full.why, /^shared/);
  assert.match(selectGroups(['.claude/skills/verify/verify.mjs'], RULES).full.why, /^shared/);
  assert.equal(selectGroups(['alameen/dev/seed.mjs'], RULES).full.why, 'unmapped');
});

test('record navigation selects its own checks and preserves the full shared renderer pass', () => {
  const layout = 'packages/twenty-front/src/modules/page-layout';
  for (const path of ['components/AlameenRecordTabs.tsx', 'utils/getAlameenRecordTabPresentation.ts']) {
    assert.ok(selectGroups([`${layout}/${path}`], RULES).groups.includes('record-tabs'));
  }
  assert.ok(selectGroups([`${layout}/components/PageLayoutTabsRenderer.tsx`], RULES).full);
});

test('Marketing shares Back with decisions and the sidebar with make-it-ours', () => {
  const src = 'packages/twenty-apps/alameen/src';
  const back = 'packages/twenty-front/src/modules/page-layout/widgets/front-component/utils/trackDecisionReturn.ts';
  for (const [file, groups] of [
    [`${src}/marketing/brief/ShootBrief.tsx`, ['cut-results', 'marketing', 'media-revisions', 'next-shoot']],
    [back, ['decisions', 'marketing']],
    [`${src}/navigation-menu-items/marketing.navigation-menu-item.ts`, ['make-it-ours', 'marketing']],
    [`${src}/logic-functions/marketing-campaigns.logic-function.ts`, ['marketing', 'next-shoot']],
  ]) {
    const selection = selectGroups([file], RULES);
    assert.equal(selection.full, null, file);
    assert.deepEqual(selection.groups.sort(), groups, file);
  }
  for (const name of ['listing-record-page', 'today']) {
    assert.ok(selectGroups([`${src}/page-layouts/${name}.page-layout.ts`], RULES).groups.includes('marketing'));
  }
});

test('docs only runs no group; a step file runs its group', () => {
  assert.deepEqual(selectGroups(['README.md', 'packages/twenty-docs/a/b.md'], RULES), { full: null, mapped: selectGroups(['README.md', 'packages/twenty-docs/a/b.md'], RULES).mapped, groups: [] });
  assert.deepEqual(selectGroups(['.claude/skills/verify/deals.mjs'], RULES).groups, ['deals']);
});

test('the inventory probe runs reports and its shared app files also run commission', () => {
  const probe = selectGroups(['.claude/skills/verify/report-inventory.mjs'], RULES);
  assert.equal(probe.full, null);
  assert.deepEqual(probe.groups, ['reports']);
  for (const file of ['jobs/inventory-gap.ts', 'jobs/inventory-gap-read.ts', 'front-components/inventory-gap.tsx']) {
    const selection = selectGroups([`packages/twenty-apps/alameen/src/${file}`], RULES);
    assert.equal(selection.full, null, file);
    const expected = file.startsWith('jobs/') ? ['commission', 'marketing', 'next-shoot', 'reports'] : ['commission', 'reports'];
    assert.deepEqual(selection.groups.sort(), expected, file);
  }
});

test('both buyer-context entry points run offer comparisons and the seller follow-up', () => {
  for (const file of ['logic-functions/buyer-context.logic-function.ts', 'front-components/buyer-context.front-component.tsx']) {
    const selection = selectGroups([`packages/twenty-apps/alameen/src/${file}`], RULES);
    assert.equal(selection.full, null);
    assert.deepEqual(selection.groups.sort(), ['approved-script', 'buyer-money', 'buyer-priority', 'connections', 'contact-permission', 'decisions', 'family-intake', 'leads', 'make-it-ours', 'offered', 'posts', 'pulse']);
  }
});

test('the sale resolution field runs buyer context and both merge paths', () => {
  const selection = selectGroups(['packages/twenty-apps/alameen/src/fields/person-sale-resolution-id.field.ts'], RULES);
  assert.equal(selection.full, null);
  assert.deepEqual(selection.groups.sort(), ['buyer-money', 'offered', 'owner-called', 'person-merge']);
});

test('stepsFor keeps list order and always starts with sign-in', () => {
  const steps = ['sign-in', 'a', 'b', 'c'].map((name, i) => ({ name, group: i < 2 ? 'people' : i === 2 ? 'x' : 'y' }));
  assert.deepEqual(stepsFor(steps, []), ['sign-in']);
  assert.deepEqual(stepsFor(steps, ['y', 'x']), ['sign-in', 'b', 'c']);
});

test('changedFiles reads a range as given, and a base plus uncommitted work', () => {
  const calls = [];
  const git = (args) => { calls.push(args.join(' ')); return args[0] === 'ls-files' ? 'new.ts\n' : 'a.ts\n'; };
  assert.deepEqual(changedFiles('x...y', git), ['a.ts']);
  assert.deepEqual(calls, ['diff --name-only --no-renames x...y']);
  assert.deepEqual(changedFiles('origin/develop', git), ['a.ts', 'new.ts']);
});

test('a package.json whose only change is the version maps to no group', () => {
  const rules = [{ glob: 'a/package.json', groups: [ALL], why: 'deps', ignoreKeys: ['version'] }];
  assert.deepEqual(selectGroups(['a/package.json'], rules, { sameIgnoring: () => true }).groups, []);
  assert.equal(selectGroups(['a/package.json'], rules, { sameIgnoring: () => false }).full.why, 'shared (deps)');
});

test('verify.mjs edits that only register a step module are not a change to any other group', () => {
  const registers = [
    "+import { fooSteps } from './foo.mjs';",
    "+const foo = fooSteps({ FRONT, SERVER, DEV, shot });",
    "+  'lead-lifecycle': foo,",
    "-    for (const steps of [baseProbe, listings]) {",
    "+    for (const steps of [baseProbe, listings, foo]) {",
  ].join('\n');
  assert.equal(onlyRegisters(registers), true);
  assert.equal(onlyRegisters(`${registers}\n+    await page.click('x');`), false);
  assert.equal(onlyRegisters("-  { pattern: /x/, reason: 'y' },"), false);
  const rules = [{ glob: 'verify.mjs', groups: [ALL], why: 'runs every step', registersOnly: true }];
  assert.deepEqual(selectGroups(['verify.mjs'], rules, { onlyRegisters: () => true }).groups, []);
  assert.equal(selectGroups(['verify.mjs'], rules, { onlyRegisters: () => false }).full.why, 'shared (runs every step)');
});

test('a file that only gains lines is no change to existing features', () => {
  assert.equal(onlyAdds('+++ b/x\n@@ -1,0 +2 @@\n+  newThing: uid("a"),'), true);
  assert.equal(onlyAdds('--- a/x\n+++ b/x\n@@ -3 +3 @@\n-  a: 1,\n+  a: 2,'), false);
  const rules = [{ glob: 'ids.ts', groups: [ALL], why: 'ids', additiveOnly: true }];
  assert.deepEqual(selectGroups(['ids.ts'], rules, { onlyAdds: () => true }).groups, []);
  assert.equal(selectGroups(['ids.ts'], rules, { onlyAdds: () => false }).full.why, 'shared (ids)');
});

test('every step module registers itself, each under its own name', () => {
  const files = tracked.filter((f) => /^\.claude\/skills\/verify\/[^/]+\.mjs$/.test(f) && /^export const \w+Steps = /m.test(readFileSync(join(ROOT, f), 'utf8')));
  assert.deepEqual(files.map((f) => f.split('/').pop()).sort(), MODULES.map((m) => m.file).sort());
  for (const m of MODULES) assert.equal(m.file, `${m.name}.mjs`);
  assert.deepEqual(selectGroups(['.claude/skills/verify/whatsapp.mjs'], RULES).groups, ['whatsapp']);
});

test("a module's scope rows add its group to what the first matching row gives", () => {
  const rules = [
    { glob: 'shared.ts', groups: ['a'], why: 'shared' },
    { glob: '**/*.md', groups: [], why: 'docs' },
    { glob: 'shared.ts', groups: ['b'], why: 'b reads it', adds: true },
    { glob: 'only-c.ts', groups: ['c'], why: 'c reads it', adds: true },
    { glob: 'all.ts', groups: [ALL], why: 'all' },
    { glob: 'all.ts', groups: ['c'], why: 'c reads it', adds: true },
  ];
  assert.deepEqual(selectGroups(['shared.ts'], rules).groups.sort(), ['a', 'b']);
  assert.deepEqual(selectGroups(['only-c.ts'], rules).groups, ['c']);
  assert.match(selectGroups(['all.ts'], rules).full.why, /^shared/);
  assert.equal(selectGroups(['other.ts'], rules).full.why, 'unmapped');
});

test('after a base merge, only groups both sides affect rerun', () => {
  const all = ['people', 'a', 'b', 'c'];
  const full = { full: { file: 'x', why: 'unmapped' }, mapped: [], groups: [] };
  const some = (...groups) => ({ full: null, mapped: [], groups });
  assert.deepEqual(overlap(some('a', 'b'), some('b', 'c'), all).groups, ['b']);
  assert.deepEqual(overlap(some('a'), some('c'), all).groups, []);
  assert.deepEqual(overlap(full, some('c'), all).groups, ['c']);
  assert.deepEqual(overlap(some('a', 'b'), full, all).groups, ['a', 'b']);
  assert.ok(overlap(full, full, all).full);
});

test('mergeParents reads the piece and the merged-in parent, and refuses a plain commit', () => {
  assert.deepEqual(mergeParents('HEAD', () => 'm p1 p2\n'), ['p1', 'p2']);
  assert.throws(() => mergeParents('HEAD', () => 'c p1\n'), /not a merge/);
});

test('review all uncertain files together and retain mapped consumers in either order', () => {
  const paths = ['unknown.ts', '.claude/skills/verify/api.mjs', '.claude/skills/verify/deals.mjs'];
  for (const files of [paths, [...paths].reverse()]) {
    const plan = selectGroups(files, RULES);
    assert.equal(plan.unresolved.length, 2);
    assert.ok(plan.groups.includes('deals'));
    assert.ok(plan.full);
  }
});

test('helpers with known consumers do not select every group', () => {
  for (const [file, expected] of [['family-files', 'family-intake'], ['facebook-provider', 'connections']]) {
    const plan = selectGroups([`.claude/skills/verify/${file}.mjs`], RULES);
    assert.equal(plan.full, null);
    assert.deepEqual(plan.groups, [expected]);
  }
  for (const name of ['person-merge', 'record-tabs', 'buyer-priority']) {
    assert.ok(groupsOf('.claude/skills/verify/tabs.mjs').includes(name));
  }
  assert.ok(selectGroups(['.claude/skills/verify/new-helper.mjs'], RULES).full);
});

test('missing or empty selectors stop before stack health checks', () => {
  for (const [args, error] of [[[], /Preview with/], [['--only'], /nonempty/]]) {
    const result = spawnSync(process.execPath, ['.claude/skills/verify/verify.mjs', ...args], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.doesNotMatch(result.stdout, /healthz/);
  }
});
