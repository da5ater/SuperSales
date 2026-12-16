#!/usr/bin/env node
// Turns what exists today into ledger events, so no change is uncovered and no closed card comes back as new.
//   build-backfill.mjs --state <old state folder> --drafts <draft-cards.json> --skips <skips.json> --features <features.json> --out <store dir>
//     [--cards <cards.json>]   hand-written cards in the new shape; they replace the imported record of the same PR
//     [--prs <prs.json>]       merged PR list with bodies (gh pr list --json number,title,body): reads `catch-up` blocks the sync missed
// Old records (tabs.json) become one card each, marked "legacy" until someone rewrites them in the new shape.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sh } from './lib.mjs';

const a = Object.fromEntries(process.argv.slice(2).reduce((r, v, i, all) => (v.startsWith('--') ? [...r, [v.slice(2), all[i + 1]]] : r), []));
const J = (f, d) => (f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
const features = J(a.features, { order: [], pieces: {} });
const records = J(join(a.state, 'tabs.json'), []);
const seen = J(join(a.state, 'seen.json'), {});
const extra = [];
for (const p of J(a.prs, [])) {
  const m = /```catch-up\s*\n([\s\S]*?)```/.exec(p.body ?? '');
  if (m && !records.some((r) => r.pr === p.number)) { try { const r = JSON.parse(m[1]); extra.push({ ...r, pr: p.number, merged_at: r.merged_at ?? p.mergedAt }); } catch { /* bad block: the coverage check reports the PR */ } }
}
const skips = J(a.skips, {});
const drafts = J(a.drafts, []);
const handwritten = J(a.cards, []);
const events = []; const at = '2026-12-16T00:00:00.000Z'; const by = 'backfill';
const ev = (e) => events.push({ t: at, by, ...e });

const handled = new Set(handwritten.flatMap((c) => c.prs));
const legacy = [...records, ...extra].filter((r) => !skips[r.pr] && !handled.has(r.pr));
const upkeepWithBlock = extra.filter((r) => skips[r.pr]).length;
for (const r of legacy) {
  const feature = features.pieces[r.piece] ?? features.pieces[String(r.piece).replace(/-.*/, '')] ?? 'Other';
  const card = {
    slug: `pr-${r.pr}`, legacy: true, feature, title: r.title, prs: [r.pr], piece: r.piece,
    what_is: '', where: r.where ?? '', before: [],
    changed: r.tabs.map((t) => t.changed).join(' '),
    steps: r.tabs.map((t) => ({ do: t.do, see: t.see, path: t.path, user: t.user, url: t.url })),
    moves: r.tabs.map((t) => t.fits).filter(Boolean), decisions: r.decisions ?? [],
  };
  ev({ k: 'card', c: card.slug, card });
  const keys = r.tabs.map((t, i) => t.key ?? `${r.piece}-${i + 1}`);
  const first = keys.map((k) => seen[k]).filter(Boolean).sort()[0];
  if (keys.length && keys.every((k) => seen[k])) ev({ k: 'seen', c: card.slug, t: keys.map((k) => seen[k]).sort().pop(), by: 'imported-seen.json' });
  else if (first) ev({ k: 'note', c: card.slug, text: `Imported: ${keys.filter((k) => seen[k]).length} of ${keys.length} tabs were opened on the old laptop; the card stays new until you open it.`, by: 'imported-seen.json' });
}
for (const c of [...handwritten, ...drafts]) ev({ k: 'card', c: c.slug, card: { ...c, feature: c.feature ?? features.pieces[c.piece] ?? 'Other' } });
for (const [pr, reason] of Object.entries(skips)) ev({ k: 'skip', pr: Number(pr), reason });
mkdirSync(join(a.out, 'ledger'), { recursive: true });
writeFileSync(join(a.out, 'ledger', 'backfill.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
console.log(`${events.length} events: ${legacy.length} legacy cards, ${handwritten.length} hand-written, ${drafts.length} drafts, ${Object.keys(skips).length} skips (${upkeepWithBlock} upkeep PRs had a block), ${Object.keys(seen).length} seen keys read`);
