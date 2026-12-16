#!/usr/bin/env node
// Checks catch-up records against the shape in skills/catch-up/SKILL.md. One line per problem, exit 1 if any.
//   node lint-tabs.mjs [tabs.json] [--against old.json]
// Default file: $STATE/tabs.json. With --against old.json the file holds candidate records (a piece's new record, before
// its PR merges): they are added to old.json by `pr` the way sync-tabs.mjs does, and no key of old.json may go.
// pr and merged_at may be left out of a record: sync-tabs.mjs fills both from the merged PR.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keysOf, upsert } from './records.mjs';

const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const TEXT_FIELDS = ['label', 'changed', 'do', 'see', 'why'];
const filled = (v) => typeof v === 'string' && v.trim() !== '';
const outsideChips = (s) => s.replace(/\[\[.*?\]\]/gs, '');

// Word sets for the repeat check: a journey step that says what a tab already says makes Mohamed read one fact twice.
const words = (s) => new Set(outsideChips(String(s ?? '')).toLowerCase().match(/[a-z0-9.%]+/g) ?? []);
const overlap = (a, b) => { const A = words(a), B = words(b); if (A.size < 4 || B.size < 4) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); };
const chipNames = (s) => [...String(s ?? '').matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]);

export const lint = (records, { requireFits = false, requireJourney = false, requireWhere = false, glossary = null } = {}) => {
  const out = [];
  if (!Array.isArray(records)) return ['tabs file is not a JSON array'];
  const arabic = (where, v) => { if (typeof v === 'string' && ARABIC.test(outsideChips(v))) out.push(`${where}: Arabic outside [[ ]]`); };
  records.forEach((r, i) => {
    const at = `${r?.piece ?? `record ${i}`} #${r?.pr ?? '?'}`;
    if (!filled(r?.piece)) out.push(`${at}: piece missing`);
    if (r?.pr !== undefined && !Number.isInteger(r.pr)) out.push(`${at}: pr must be a number`);
    if (r?.merged_at !== undefined && !filled(r.merged_at)) out.push(`${at}: merged_at is empty`);
    if (!filled(r?.title)) out.push(`${at}: title missing`); else arabic(`${at} title`, r.title);
    if (!Array.isArray(r?.decisions)) out.push(`${at}: decisions must be an array`);
    else r.decisions.forEach((d, n) => { if (!filled(d)) out.push(`${at} decisions[${n}]: empty`); else arabic(`${at} decisions[${n}]`, d); });
    const steps = r?.journey;
    if (steps === undefined) { if (requireJourney && !filled(r?.journey_skip)) out.push(`${at}: journey missing (2 or more steps, or journey_skip with one plain reason)`); }
    else if (!Array.isArray(steps) || steps.length < 2) out.push(`${at}: journey needs 2 or more steps`);
    else steps.forEach((s, n) => {
      for (const f of ['label', 'do', 'see', 'means']) {
        if (!filled(s?.[f])) out.push(`${at} journey step ${n + 1} ${f}: missing`); else arabic(`${at} journey step ${n + 1} ${f}`, s[f]);
      }
      if (filled(s?.url) && !s.url.startsWith('/evidence/')) out.push(`${at} journey step ${n + 1} url: must start with /evidence/`);
      if (filled(s?.path) && !s.path.startsWith('/')) out.push(`${at} journey step ${n + 1} path: must start with /`);
    });
    if (filled(r?.where)) arabic(`${at} where`, r.where);
    else if (requireWhere) out.push(`${at}: where missing (the path to this place from the app's menu, e.g. "[[الناس]] > a person > tab [[العميل]]")`);
    if (!Array.isArray(r?.tabs) || !r.tabs.length) { out.push(`${at}: tabs must be a non-empty array`); return; }
    if (Array.isArray(steps)) steps.forEach((s, n) => r.tabs.forEach((t, k) => {
      if (overlap(s?.see, t?.see) >= 0.6 || overlap(s?.do, t?.do) >= 0.7) out.push(`${at} journey step ${n + 1} repeats tab ${k + 1}: say it once (drop the tab, or make the step about what happens next)`);
    }));
    if (glossary) {
      const texts = [r.where, r.title, ...r.tabs.flatMap((t) => [t.label, t.changed, t.do, t.see, t.why, t.fits]), ...(Array.isArray(steps) ? steps.flatMap((s) => [s.label, s.do, s.see, s.means]) : [])];
      for (const name of new Set(texts.flatMap(chipNames))) if (!filled(glossary[name])) out.push(`${at}: [[${name}]] has no plain meaning in glossary.json`);
    }
    r.tabs.forEach((t, n) => {
      const w = `${at} tab ${n + 1}`;
      if ('look_for' in t) out.push(`${w}: look_for is gone, move it into see`);
      for (const f of TEXT_FIELDS) {
        if (!filled(t[f])) out.push(`${w} ${f}: missing`);
        else arabic(`${w} ${f}`, t[f]);
      }
      if (filled(t.fits)) arabic(`${w} fits`, t.fits);
      else if (requireFits) out.push(`${w} fits: missing`);
      if (filled(t.url)) { if (!t.url.startsWith('/evidence/')) out.push(`${w} url: must start with /evidence/`); }
      else {
        if (!filled(t.path) || !t.path.startsWith('/')) out.push(`${w} path: must start with / (or give url)`);
        if (!filled(t.user)) out.push(`${w} user: missing (or give url)`);
      }
    });
  });
  return out;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ai = args.indexOf('--against');
  const against = ai >= 0 ? args.splice(ai, 2)[1] : null;
  const file = args[0] ?? join(process.env.STATE ?? join(process.env.HOME, '.claude/orchestrate/alameen/current'), 'tabs.json');
  const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { console.error(`${f}: ${e.message}`); process.exit(1); } };
  if (ai >= 0 && !existsSync(against)) { console.error(`--against ${against}: no such file`); process.exit(1); }
  const records = read(file);
  const gfile = join(dirname(against ?? file), 'glossary.json');
  const glossary = against ? (existsSync(gfile) ? read(gfile) : {}) : null;
  const problems = lint(records, { requireFits: Boolean(against), requireJourney: Boolean(against), requireWhere: Boolean(against), glossary });
  if (against && Array.isArray(records) && records.every((r) => Array.isArray(r?.tabs))) {
    const old = read(against);
    const { out, warnings } = upsert(old, records);
    problems.push(...warnings.map((w) => w.replace('kept the cached record, ', '')));
    const have = new Set(keysOf(out));
    for (const key of keysOf(old)) if (!have.has(key)) problems.push(`${key}: existing tab is gone (never drop or reorder tabs)`);
  }
  problems.forEach((p) => console.log(p));
  if (problems.length) process.exit(1);
  console.log(`${file}: ok`);
}
