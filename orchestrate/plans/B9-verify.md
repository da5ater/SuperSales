# B9 verifier brief (2026-12-09)

Goal: independently verify piece B9 of the Al-Amin CRM (da5ater/alameen#45) on a live dev stack: a Listing shows, in Arabic, its photos by shot, edited videos, posts with links, Q&A and a readiness checklist; a Vivia context holds no private field and no internal media; uploading the same photo twice keeps one file. You did not write this code. Find what is broken; do not fix product code.

## Code
/home/mohamed/Personal/alameen-b9, stacked branches on origin/develop: B9a `b9-listing-media` 4c119ac5ad (0.14.13), B9b `b9b-readiness` 2c89c167ca (0.14.14), B9c `b9c-media-file` d0e6cc0de7 (0.14.15). Verify at the B9c head (it includes the others); check out `b9c-media-file`. You may edit only verify scripts under .claude/skills/verify/ and alameen/dev/.env if a step itself is wrong, and say so. Commit nothing else; do not push.

Read: .claude/skills/verify/SKILL.md (how to run), ~/.claude/orchestrate/alameen/plans/B9.md (Mohamed's answers), B9-opus.md (U1 spike items a-e, invariants 1-12, verify steps), B9-review.md and B9-fix1.md (what was fixed and what the fixer said is unproven live).

## Stack rules (strict; machine is shared)
- Before starting: `free -m` available ≥ 4600 MB. If not, wait (check every 2 min, up to 60 min), then report blocked. Never stop another thread's stack (B6 on 3300/3301, B3's alameen-b3 compose).
- Slot 2 ports: server 3500, front 3501, pg 3532, redis 3579, compose project `alameen-b9`, in alameen/dev/.env of this worktree.
- Every heavy step under the heavy lock. Commands that exit fully (root `yarn install`, builds, full verify, Playwright): `flock /home/mohamed/.cache/alameen-tmp/heavy.lock <cmd>`. Commands that leave daemons running (`alameen/dev/up.sh`, serve-front, dev servers): `flock -o /home/mohamed/.cache/alameen-tmp/heavy.lock <cmd>`, or the server and worker inherit the lock and block every other thread for hours.
- `export PATH=~/.local/bin:$PATH TMPDIR=~/.cache/alameen-tmp`. Playwright browsers only from ~/.cache/alameen-playwright; never `playwright install`.
- Logins mohamed@alameen.dev / mohamed@alameen.dev, dad@alameen.dev / dad@alameen.dev; workspace عقارات الأمين. Don't sign in by hand while verify runs.
- When done, stop your stack (`alameen/dev/down.sh` in this worktree, project alameen-b9 only; the volume stays so a later start for the handoff is fast); stop any chrome you started; remove your temp files from ~/.cache/alameen-tmp. Other threads take turns on the one stack slot.

## What to run and report
1. Unit: in packages/twenty-apps/alameen, `yarn lint && yarn typecheck && yarn test` (tails).
2. Stack up; `alameen/dev/app.sh` installs 0.14.15; `app.sh --check` clean; `pg_indexes` for the five new tables.
3. U1 spike items a-e from B9-opus.md, each with evidence (logs, psql, ls of storage): media.* trigger on create and file change; sharp loads from the deps layer and the thumbnail uploads and links; destroy removes the core.file row and the blob (and the per-object destroy grant works with canDestroyAllObjectRecords false); worker peak RSS with 20 photos at once (docker stats / ps); four TABLE widgets in the فيفيا tab render.
4. The full verify run (`verify.mjs`, all steps including listing-vivia-tab, vivia-context-boundary, listing-checklist, media-dedupe, media-thumbnail, cleanup). Then run every B9 step again from step 1 to prove reruns pass.
5. Live checks the fixer flagged: root `medias` filter and orderBy honoured; `checksum: { is: NULL }` filter works; `<bdi>` in the task body renders; the duplicate task targets the kept Media (targetMediaId) and, for a different listing, the copy's listing; a duplicate with a MediaSend is kept with checksum null.
6. Same photo twice: psql shows one Media and one core.file row for that sha256; trash the original and re-upload → restored, still one blob.
7. Arabic/RTL: screenshots (save under ~/.claude/orchestrate/alameen/handoffs/b9-shots/) of the Listing فيفيا tab, the checklist, a Media page, a Post page. Read the browser console and the server/worker logs; list every error and React warning.

You may spawn 0 agents. Write the report to ~/.claude/orchestrate/alameen/plans/B9-verify-report.md: each check PASS/FAIL with evidence, every bug with repro, and the exact URLs (record ids) of the sample listing, a Media and a Post for the handoff. Reply with a short summary.
