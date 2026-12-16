// Shared by ledger.mjs, check.mjs and the page. Plain node, no packages.
import { existsSync, readFileSync, readdirSync, mkdirSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir, hostname } from 'node:os';
import { execFileSync } from 'node:child_process';

export const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
export const expand = (p) => (p ?? '').replace(/^~(?=\/|$)/, homedir());

// The project settings file: .catch-up.json in the project folder (or any folder above the cwd), --project <file>, or $CATCH_UP_PROJECT.
export const findSettings = (explicit) => {
  const given = explicit ?? process.env.CATCH_UP_PROJECT;
  if (given) return resolve(expand(given));
  for (let d = process.cwd(); ; d = dirname(d)) {
    for (const rel of ['.catch-up.json', '.claude/catch-up.json']) if (existsSync(join(d, rel))) return join(d, rel);
    if (dirname(d) === d) throw new Error('no .catch-up.json here or above; give --project <file> or set CATCH_UP_PROJECT');
  }
};
export const loadSettings = (explicit) => {
  const file = findSettings(explicit);
  const s = JSON.parse(readFileSync(file, 'utf8'));
  s.file = file; s.dir = dirname(file);
  s.ledger = { type: 'git', branch: 'catch-up-ledger', ...s.ledger };
  s.cache = expand(s.ledger.cache ?? `~/.cache/catch-up/${s.project}`);
  return s;
};

// Who is writing. Each writer appends only to its own file, so two machines never edit the same line.
export const writerId = () => (process.env.CATCH_UP_BY ?? `${hostname()}`).replace(/[^\w.-]/g, '-');

const eventFiles = (root) => {
  const dir = join(root, 'ledger');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(dir, f)) : [];
};
export const readEvents = (root) => eventFiles(root).flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)).sort((a, b) => String(a.t).localeCompare(String(b.t)));
export const appendEvent = (root, ev) => {
  const e = { t: new Date().toISOString(), by: writerId(), ...ev };
  mkdirSync(join(root, 'ledger'), { recursive: true });
  appendFileSync(join(root, 'ledger', `${e.by}.jsonl`), JSON.stringify(e) + '\n');
  return e;
};

// Fold the events into review state. Monotonic on purpose: nothing a machine writes can make a seen card new again.
export const fold = (events) => {
  const cards = new Map(); const skips = new Map();
  const get = (c) => cards.get(c) ?? (cards.set(c, { slug: c, seen: null, verdict: null, notes: [], walks: [], readSeconds: 0 }), cards.get(c));
  for (const e of events) {
    if (e.k === 'card') Object.assign(get(e.c), { card: e.card, prs: e.card?.prs ?? [], updated: e.t });
    else if (e.k === 'skip') skips.set(e.pr, { reason: e.reason, by: e.by, t: e.t });
    else if (e.k === 'unskip') skips.delete(e.pr);
    else if (e.k === 'seen') { const c = get(e.c); c.seen ??= { t: e.t, by: e.by }; }
    else if (e.k === 'verdict') get(e.c).verdict = { v: e.v, text: e.text ?? '', t: e.t, by: e.by };
    else if (e.k === 'note') get(e.c).notes.push({ text: e.text, t: e.t, by: e.by });
    else if (e.k === 'read') get(e.c).readSeconds += Number(e.seconds) || 0;
    else if (e.k === 'walk') get(e.c).walks.push({ ok: e.ok, minutes: e.minutes, t: e.t, by: e.by, shots: e.shots });
  }
  const covered = new Map();
  for (const c of cards.values()) for (const pr of c.prs ?? []) covered.set(pr, { card: c.slug });
  for (const [pr, s] of skips) if (!covered.has(pr)) covered.set(pr, { skip: s.reason });
  return { cards, skips, covered };
};

export const mergedPrs = (s) => {
  const out = sh('gh', ['pr', 'list', '-R', s.repo, '--state', 'merged', '--base', s.base ?? 'develop', '--search', `merged:>=${s.since}`, '--limit', '500', '--json', 'number,title,mergedAt,labels']);
  return JSON.parse(out).sort((a, b) => a.number - b.number);
};
export const autoSkip = (s, title) => { for (const r of s.skip_rules ?? []) if (new RegExp(r.title, 'i').test(title)) return r.reason; return null; };

// PRs a run opened and has not merged yet (drafts included): a piece ends at a ready PR, so these need cards too.
export const openPrsSince = (s, since) => {
  const out = sh('gh', ['pr', 'list', '-R', s.repo, '--state', 'open', '--base', s.base ?? 'develop', '--author', '@me', '--search', `created:>=${since.slice(0, 10)}`, '--limit', '100', '--json', 'number,title,createdAt']);
  return JSON.parse(out).filter((p) => p.createdAt >= since).map((p) => ({ number: p.number, title: p.title, mergedAt: p.createdAt }));
};
