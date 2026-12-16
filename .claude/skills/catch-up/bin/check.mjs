#!/usr/bin/env node
// Checks the ledger and fails (exit 1) when the review is incomplete. One line per problem.
//   check.mjs coverage [--prs prs.json] [--store dir]   every merged product PR has a card or a skip line
//   check.mjs lint [--store dir] [--strict]             cards have the shape in SKILL.md; legacy cards only warn unless --strict
//   check.mjs gate [--pr N]... [--since ISO] [--hook]   the end-of-piece and end-of-run check autopilot runs
// --store <dir> reads a ledger folder directly (offline); without it the project's ledger is pulled first.
// gate --hook is for an agent's Stop hook: it does nothing unless the repo's git folder holds catch-up-run (autopilot writes
// it with `start-run` inside the repo's git folder; its content is the run's start time) and then blocks the stop while a PR is uncovered.
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sh, runMarker, loadSettings, readEvents, fold, mergedPrs, openPrsSince, autoSkip } from './lib.mjs';

const args = process.argv.slice(2); const cmd = args.shift();
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const all = (n) => { const out = []; for (let i = args.indexOf(`--${n}`); i >= 0; i = args.indexOf(`--${n}`)) out.push(args.splice(i, 2)[1]); return out; };
const flag = (n) => { const i = args.indexOf(`--${n}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const store = opt('store'); const prsFile = opt('prs'); const project = opt('project'); const hook = flag('hook'); const strict = flag('strict');
const prNums = all('pr').map(Number); let since = opt('since');
const HERE = dirname(fileURLToPath(import.meta.url));

let S;
try { S = loadSettings(project); } catch (e) { if (hook) process.exit(0); throw e; }
if (hook) {
  const marker = runMarker();
  if (!marker || !existsSync(marker)) process.exit(0);
  since = readFileSync(marker, 'utf8').trim() || since;
}
const state = () => {
  if (store) { const st = fold(readEvents(store)); return { cards: [...st.cards.values()].filter((c) => c.card), skips: Object.fromEntries(st.skips) }; }
  return JSON.parse(sh('node', [join(HERE, 'ledger.mjs'), 'dump', '--project', S.file]));
};
const prs = () => (prsFile ? JSON.parse(readFileSync(prsFile, 'utf8')).sort((a, b) => a.number - b.number) : mergedPrs(S));
const coverage = (st, list) => {
  const card = new Map(); for (const c of st.cards) for (const p of c.card?.prs ?? c.prs ?? []) card.set(p, c.slug ?? c.card.slug);
  return list.map((p) => ({ ...p, card: card.get(p.number), skip: st.skips[p.number]?.reason ?? st.skips[p.number] }));
};

const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/; const outside = (s) => String(s ?? '').replace(/\[\[.*?\]\]/gs, '');
const chips = (s) => [...String(s ?? '').matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]);
const words = (s) => new Set(outside(s).toLowerCase().match(/[a-z0-9.%]+/g) ?? []);
const overlap = (a, b) => { const A = words(a), B = words(b); if (A.size < 5 || B.size < 5) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); };
const filled = (v) => typeof v === 'string' && v.trim() !== '';

export const lintCard = (c, glossary = {}) => {
  const out = []; const at = c.slug;
  for (const f of ['title', 'what_is', 'where', 'changed']) if (!filled(c[f])) out.push(`${at}: ${f} missing`);
  if (!Array.isArray(c.prs) || !c.prs.length) out.push(`${at}: prs must list the PRs this card covers`);
  if (!Array.isArray(c.before) || !c.before.length) out.push(`${at}: before missing (what must exist first; write "nothing" in words if so)`);
  if (!Array.isArray(c.steps) || !c.steps.length) out.push(`${at}: steps missing`);
  else c.steps.forEach((s, i) => { for (const f of ['label', 'do', 'see']) if (!filled(s?.[f])) out.push(`${at} step ${i + 1}: ${f} missing`); });
  if ((c.steps ?? []).length === 1) out.push(`${at}: a card is a journey of 2 or more connected steps from the start; for one screen write why in a skip line`);
  if (!Array.isArray(c.moves)) out.push(`${at}: moves must be an array (what else moves when this changes)`);
  const texts = [c.title, c.what_is, c.where, c.changed, ...(c.before ?? []), ...(c.moves ?? []), ...(c.decisions ?? []), ...(c.steps ?? []).flatMap((s) => [s.do, s.see])];
  texts.forEach((t) => { if (ARABIC.test(outside(t))) out.push(`${at}: Arabic outside [[ ]]: "${String(t).slice(0, 40)}"`); });
  const gl = { ...glossary, ...(c.words ?? {}) };
  for (const n of new Set(texts.flatMap(chips))) if (!filled(gl[n])) out.push(`${at}: [[${n}]] has no plain meaning in words`);
  (c.steps ?? []).forEach((s, i) => { if (overlap(s.see, c.changed) >= 0.6) out.push(`${at} step ${i + 1}: repeats "changed" (say each fact once)`); });
  (c.moves ?? []).forEach((m, i) => { if (overlap(m, c.changed) >= 0.6) out.push(`${at} moves[${i + 1}]: repeats "changed"`); });
  return out;
};

const fail = (lines) => { for (const l of lines) console.log(l); process.exit(lines.length ? 1 : 0); };
if (cmd === 'coverage') {
  const st = state(); const rows = coverage(st, prs());
  const open = rows.filter((r) => !r.card && !r.skip);
  const cards = rows.filter((r) => r.card).length; const skips = rows.filter((r) => !r.card && r.skip).length;
  console.log(`merged PRs ${rows.length}: ${cards} on a card, ${skips} skipped with a reason, ${open.length} uncovered (${Math.round(((rows.length - open.length) / rows.length) * 100)}% covered)`);
  fail(open.map((r) => `#${r.number} ${r.title} ${autoSkip(S, r.title) ? `(rule says: ${autoSkip(S, r.title)}; write the skip)` : '(no card, no skip)'}`));
} else if (cmd === 'lint') {
  const st = state(); const gl = existsSync(join(S.dir, 'glossary.json')) ? JSON.parse(readFileSync(join(S.dir, 'glossary.json'), 'utf8')) : {};
  const lines = []; let legacy = 0;
  for (const c of st.cards) { const card = c.card ?? c; if (card.legacy) { legacy++; if (!strict) continue; } lines.push(...lintCard(card, gl)); }
  console.log(`${st.cards.length} cards, ${legacy} legacy (${strict ? 'checked' : 'not checked, rewrite them as they are touched'}), ${lines.length} problems`);
  fail(lines);
} else if (cmd === 'gate') {
  const st = state(); const lines = [];
  const list = prNums.length ? prNums.map((n) => ({ number: n, title: `#${n}` })) : since ? [...prs().filter((p) => p.mergedAt >= since), ...(prsFile ? [] : openPrsSince(S, since))] : [];
  if (!prNums.length && !since) lines.push('gate needs --pr N or --since ISO (or a .catch-up-run marker with --hook)');
  for (const r of coverage(st, list)) {
    if (!r.card && !r.skip) lines.push(`#${r.number} ${r.title}: no card and no skip line in the ledger. Write the card (SKILL.md) or: ledger.mjs skip ${r.number} "<one line why>"`);
  }
  const bad = st.cards.filter((c) => (c.card?.prs ?? []).some((p) => list.some((l) => l.number === p)) && !(c.card.legacy)).flatMap((c) => lintCard(c.card, {}));
  lines.push(...bad);
  if (lines.length && hook) {
    // Block the stop up to three times, then let it go so a gh outage cannot trap a session. The marker says what failed.
    const tries = `${runMarker()}.tries`; const n = existsSync(tries) ? Number(readFileSync(tries, 'utf8')) || 0 : 0;
    if (n >= 3) { console.error('catch-up: gave up after 3 blocks; the run ends with these uncovered:\n' + lines.join('\n')); process.exit(0); }
    writeFileSync(tries, String(n + 1));
    console.error(`catch-up: this run is not finished.\n${lines.join('\n')}`); process.exit(2); }
  if (!lines.length && hook) rmSync(`${runMarker()}.tries`, { force: true });
  if (!lines.length) console.log(`catch-up gate: ${list.length} PR(s) covered`);
  fail(lines);
} else if (cmd === 'start-run') { // autopilot calls this first: the Stop hook then guards the run
  const m = runMarker(); if (!m) { console.error('not in a git folder'); process.exit(2); }
  writeFileSync(m, new Date().toISOString() + '\n'); rmSync(`${m}.tries`, { force: true }); console.log(`run started: ${m}`);
} else if (cmd === 'end-run') { const m = runMarker(); if (m) { rmSync(m, { force: true }); rmSync(`${m}.tries`, { force: true }); } console.log('run ended');
} else { console.error('check.mjs coverage|lint|gate|start-run|end-run'); process.exit(2); }
