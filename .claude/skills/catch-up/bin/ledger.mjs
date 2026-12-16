#!/usr/bin/env node
// The review ledger client. One log of review state per project, read and written the same way from any laptop, cloud
// session or agent: which changes have a card or a skip reason, which cards he has seen, his verdict, his notes.
//   ledger.mjs status [--json]                  counts, new cards, uncovered PRs
//   ledger.mjs card <file.json>                 add or replace a card (file holds one card, or an array)
//   ledger.mjs skip <pr> "<one-line reason>"    a merged PR with no card, and why
//   ledger.mjs seen <slug> | verdict <slug> works|broken|note ["text"] | note <slug> "text"
//   ledger.mjs walk <slug> ok|fail <minutes>    a pre-walk of the card's steps, and how long it took
//   ledger.mjs show [slug]                      one card as it stands, with seen, verdict and notes
//   ledger.mjs import <events.jsonl>            load a backfill file once
//   ledger.mjs dump                             folded state as JSON
//   ledger.mjs sync                             pull then push (every write already does both)
// Settings: .catch-up.json (see ../project.example.json). Writer name: $CATCH_UP_BY (default: this machine).
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sh, loadSettings, readEvents, appendEvent, fold, writerId } from './lib.mjs';

const args = process.argv.slice(2);
const pi = args.indexOf('--project'); const project = pi >= 0 ? args.splice(pi, 2)[1] : undefined;
const json = args.includes('--json') && args.splice(args.indexOf('--json'), 1);
const S = loadSettings(project);

// Each project has its own branch of the config repo (home/<project>): its home for the ledger (catch-up/), a verifier,
// scripts, anything the project's own repo or team does not want. The ledger lives in the catch-up/ folder of it.
const ROOT = join(S.cache, 'catch-up');
const git = (...a) => sh('git', ['-C', S.cache, ...a]);
// The store is a git branch (or a folder in any repo) cloned to a cache folder. type "dir" is a plain folder, no network.
const open = () => {
  if (S.ledger.type === 'dir') { mkdirSync(S.cache, { recursive: true }); return; }
  if (!existsSync(join(S.cache, '.git'))) {
    mkdirSync(S.cache, { recursive: true });
    sh('git', ['init', '-q', '-b', S.ledger.branch, S.cache]);
    git('remote', 'add', 'origin', S.ledger.remote);
    git('config', 'user.name', writerId()); git('config', 'user.email', 'catch-up@localhost');
  }
  pull();
};
const pull = () => {
  if (S.ledger.type === 'dir') return;
  try { git('fetch', '-q', 'origin', `+${S.ledger.branch}:refs/remotes/origin/${S.ledger.branch}`); } catch { return; } // no branch yet: the first push makes it
  try { git('rebase', '-q', `origin/${S.ledger.branch}`); } catch { git('checkout', '-q', '-B', S.ledger.branch, `origin/${S.ledger.branch}`); }
};
const push = (msg) => {
  if (S.ledger.type === 'dir') return;
  for (let i = 0; i < 5; i++) {
    git('add', '-A');
    try { git('commit', '-q', '-m', msg); } catch { return; }
    try { git('push', '-q', 'origin', `HEAD:${S.ledger.branch}`); return; } catch { git('fetch', '-q', 'origin', `+${S.ledger.branch}:refs/remotes/origin/${S.ledger.branch}`); git('rebase', '-q', `origin/${S.ledger.branch}`); }
  }
  throw new Error('could not push the ledger after 5 tries');
};
// Two agents on one machine share the cache folder, so writes take a lock (a folder; one older than 60 s is a dead writer's).
const locked = (fn) => {
  const lock = `${S.cache}.lock`; mkdirSync(join(lock, '..'), { recursive: true });
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 60000) rmSync(lock, { recursive: true }); } catch {} if (i > 600) throw new Error(`ledger lock ${lock} is held`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
  }
  try { return fn(); } finally { rmSync(lock, { recursive: true, force: true }); }
};
const write = (ev) => locked(() => { open(); const e = appendEvent(ROOT, ev); push(`${e.k} ${e.c ?? e.pr ?? ''}`.trim()); return e; });
const need = (v, what) => { if (v === undefined) { console.error(`missing ${what}`); process.exit(2); } return v; };

const cmd = args.shift();
if (cmd === 'card') {
  const cards = [].concat(JSON.parse(readFileSync(need(args[0], 'card file'), 'utf8')));
  locked(() => { open(); for (const c of cards) appendEvent(ROOT, { k: 'card', c: c.slug, card: c }); push(`card ${cards.map((c) => c.slug).join(', ')}`); });
  console.log(`${cards.length} card(s) written`);
} else if (cmd === 'skip') { write({ k: 'skip', pr: Number(need(args[0], 'pr')), reason: need(args[1], 'reason') }); console.log('skip written'); }
else if (cmd === 'seen') { write({ k: 'seen', c: need(args[0], 'slug') }); console.log('seen'); }
else if (cmd === 'verdict') {
  if (!['works', 'broken', 'note'].includes(args[1])) { console.error('verdict is works, broken or note'); process.exit(2); }
  write({ k: 'verdict', c: need(args[0], 'slug'), v: args[1], text: args[2] }); console.log('verdict written');
} else if (cmd === 'note') { write({ k: 'note', c: need(args[0], 'slug'), text: need(args[1], 'text') }); console.log('note written'); }
else if (cmd === 'walk') { write({ k: 'walk', c: need(args[0], 'slug'), ok: args[1] === 'ok', minutes: Number(need(args[2], 'minutes')) }); console.log('walk written'); }
else if (cmd === 'import') { // load a backfill file of events (build-backfill.mjs output) into the store
  const f = need(args[0], 'events file'); locked(() => { open(); mkdirSync(join(ROOT, 'ledger'), { recursive: true }); writeFileSync(join(ROOT, 'ledger', 'backfill.jsonl'), readFileSync(f)); push('import backfill'); }); console.log('imported');
} else if (cmd === 'dump') { // the whole folded state as JSON, for check.mjs and the page
  locked(open); const st = fold(readEvents(ROOT));
  console.log(JSON.stringify({ cards: [...st.cards.values()], skips: Object.fromEntries(st.skips) }));
} else if (cmd === 'sync') { locked(() => { open(); push('sync'); }); console.log('synced'); }
else if (cmd === 'show' || cmd === 'status' || cmd === undefined) {
  locked(open);
  const st = fold(readEvents(ROOT));
  if (cmd === 'show' && args[0]) { const c = st.cards.get(args[0]); console.log(JSON.stringify(c ?? null, null, 2)); process.exit(c ? 0 : 1); }
  const list = [...st.cards.values()].filter((c) => c.card);
  const fresh = list.filter((c) => !c.seen);
  const out = { cards: list.length, new: fresh.map((c) => c.slug), seen: list.length - fresh.length, skips: st.skips.size, broken: list.filter((c) => c.verdict?.v === 'broken').map((c) => c.slug), notes: list.reduce((n, c) => n + c.notes.length, 0) };
  if (json) console.log(JSON.stringify(out)); else console.log(`${out.cards} cards: ${out.seen} seen, ${out.new.length} new${out.new.length ? ` (${out.new.join(', ')})` : ''}; ${out.skips} skips; broken: ${out.broken.join(', ') || 'none'}; ${out.notes} notes`);
} else { console.error('ledger.mjs status|show|card|skip|seen|verdict|note|walk|sync'); process.exit(2); }
