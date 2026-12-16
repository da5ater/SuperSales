#!/usr/bin/env node
// Fills STATE/tabs.json from merged PRs into develop whose body holds a fenced ```catch-up block (one record).
// Upserts by pr, oldest merge first; a tab keeps the key it was first given. Takes `flock $STATE/tabs.lock` itself
// (the lock every writer of tabs.json uses). gh failing keeps the cache.
//   node sync-tabs.mjs [--json <file>]    --json reads the `gh pr list` output from a file (for tests)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, realpathSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lint } from './lint-tabs.mjs';
import { upsert } from './records.mjs';

const BLOCK = /^```catch-up[^\S\n]*\n([\s\S]*?)\n```[^\S\n]*$/m;

// Records from PR bodies. The PR number and merge time come from the PR itself.
export const recordsFrom = (prs) => {
  const records = [];
  const warnings = [];
  for (const pr of prs) {
    const block = BLOCK.exec((pr.body ?? '').replace(/\r\n/g, '\n'));
    if (!block) continue;
    try {
      const record = JSON.parse(block[1]);
      if (!record?.piece || !Array.isArray(record.tabs)) throw new Error('needs piece and tabs');
      records.push({ ...record, pr: pr.number, merged_at: pr.mergedAt ?? record.merged_at });
    } catch (e) {
      warnings.push(`PR #${pr.number}: catch-up block skipped: ${e.message}`);
    }
  }
  return { records, warnings };
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const STATE = process.env.STATE ?? join(process.env.HOME, '.claude/orchestrate/alameen/current');
  const TABS = join(STATE, 'tabs.json');
  // Run again under the lock, once.
  if (!process.env.CATCH_UP_LOCKED) {
    mkdirSync(STATE, { recursive: true });
    const run = spawnSync('flock', [join(STATE, 'tabs.lock'), process.execPath, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, CATCH_UP_LOCKED: '1' } });
    process.exit(run.status ?? 1);
  }
  const ji = process.argv.indexOf('--json');
  let prs;
  try {
    prs = JSON.parse(ji >= 0 ? readFileSync(process.argv[ji + 1], 'utf8')
      : execFileSync('gh', ['pr', 'list', '--repo', 'da5ater/alameen', '--base', 'develop', '--state', 'merged',
        '--json', 'number,body,mergedAt', '--limit', '200'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }));
  } catch (e) {
    console.error(`sync-tabs: gh failed (${String(e.message).split('\n')[0]}); keeping the cached tabs.json`);
    process.exit(0);
  }
  const cache = existsSync(TABS) ? JSON.parse(readFileSync(TABS, 'utf8')) : [];
  const found = recordsFrom(prs);
  found.records.sort((a, b) => (Date.parse(a.merged_at) || 0) - (Date.parse(b.merged_at) || 0));
  const merged = upsert(cache, found.records);
  const changed = JSON.stringify(merged.out) !== JSON.stringify(cache);
  if (changed) {
    writeFileSync(`${TABS}.tmp`, `${JSON.stringify(merged.out, null, 1)}\n`);
    renameSync(`${TABS}.tmp`, TABS);
  }
  [...found.warnings, ...merged.warnings].forEach((w) => console.log(`sync-tabs: ${w}`));
  for (const record of found.records) for (const p of lint([record])) console.log(`sync-tabs: PR #${record.pr}: ${p}`);
  console.log(`sync-tabs: ${found.records.length} catch-up records in ${prs.length} merged PRs; tabs.json ${changed ? 'updated' : 'unchanged'}`);
}
