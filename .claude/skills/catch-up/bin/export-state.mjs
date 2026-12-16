#!/usr/bin/env node
// Writes the ledger into the folder the page reads (STATE): tabs.json, seen.json, glossary.json and keymap.json.
// Run by the project's open script before the page starts. The ledger stays the one truth: seen and notes the page
// records go back to it through ledger.mjs (see page/server.mjs).
//   export-state.mjs [--project <file>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sh, loadSettings, expand } from './lib.mjs';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const i = process.argv.indexOf('--project');
const S = loadSettings(i >= 0 ? process.argv[i + 1] : undefined);
const STATE = process.env.STATE ?? expand(S.page?.state ?? `~/.claude/catch-up/${S.project}`);
const dump = JSON.parse(sh('node', [join(dirname(fileURLToPath(import.meta.url)), 'ledger.mjs'), 'dump', '--project', S.file]));
const SKILL = join(dirname(fileURLToPath(import.meta.url)), '..');
const features = S.features_file ? JSON.parse(readFileSync(existsSync(join(S.dir, S.features_file)) ? join(S.dir, S.features_file) : join(SKILL, S.features_file), 'utf8')) : { order: [] };
// Within a feature, the order the PRs were built in: later work stands on earlier work.
const rank = (c) => { const f = features.order.indexOf(c.card?.feature); return f < 0 ? 999 : f; };
const cards = dump.cards.filter((c) => c.card).sort((a, b) => rank(a) - rank(b) || (a.card.prs?.[0] ?? 0) - (b.card.prs?.[0] ?? 0));
const tabs = []; const seen = {}; const keymap = {}; const glossary = {};
for (const c of cards) {
  const k = c.card;
  Object.assign(glossary, k.words ?? {});
  const steps = k.steps ?? [];
  const rec = { piece: c.slug, pr: k.prs?.[0], prs: k.prs, title: k.title, feature: k.feature, where: k.where, decisions: k.decisions ?? [],
    tabs: steps.map((s, n) => ({ label: `Step ${n + 1}`, changed: n === 0 ? [k.what_is, k.changed].filter(Boolean).join(' ') : '—', do: s.do, see: s.see, why: n === 0 ? (k.before ?? []).join(' ') : '—', fits: n === steps.length - 1 ? (k.moves ?? []).join(' ') : undefined, path: s.path ?? '/', user: s.user ?? 'mohamed@alameen.dev', url: s.url, key: `${c.slug}-${n + 1}` })) };
  tabs.push(rec);
  for (const t of rec.tabs) { keymap[t.key] = c.slug; if (c.seen) seen[t.key] = c.seen.t; }
}
mkdirSync(STATE, { recursive: true });
for (const [f, v] of [['tabs.json', tabs], ['seen.json', seen], ['glossary.json', glossary], ['keymap.json', keymap]]) writeFileSync(join(STATE, f), `${JSON.stringify(v, null, 1)}\n`);
console.log(`export-state: ${cards.length} cards (${Object.keys(seen).length ? cards.filter((c) => c.seen).length : 0} seen) to ${STATE}`);
