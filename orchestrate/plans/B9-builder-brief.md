# B9 builder brief (2026-12-09)

Goal: build B9 (da5ater/alameen#45) in the `alameen` Twenty app so each Listing is the one complete record Vivia answers from: photos by shot, edited videos, posts with links, Q&A and a readiness checklist, with private facts kept out of anything Vivia sees, enforced in code. Done when (#45): (1) in Arabic a Listing shows its photos (by shot), edited videos, posts with links, Q&A and a readiness checklist; (2) a test proves a context built for Vivia has no private field and no internal media; (3) uploading the same photo twice keeps one file.

## Plan (read all three, in this order)
1. ~/.claude/orchestrate/alameen/plans/B9.md — the synthesis and Mohamed's answers. It wins over the others where they differ.
2. ~/.claude/orchestrate/alameen/plans/B9-opus.md — the base: data shape, findings with file:line, Q1-Q6, units U1-U6, invariants 1-12, verify steps.
3. ~/.claude/orchestrate/alameen/plans/B9-sonnet.md — read for the amendments B9.md adopts (widthPx/heightPx, sortOrder/postType names, signed URL fetched via TWENTY_API_URL, the duplicate task, unprocessed media excluded).

## Where
- Your worktree, yours alone: /home/mohamed/Personal/alameen-b9. B9a on the existing branch `b9-listing-media`; then `git checkout -b b9b-readiness` from it for B9b; then `b9c-media-file` from that for B9c. Never touch /home/mohamed/Personal/alameen, alameen-b3 or alameen-b5.
- App: packages/twenty-apps/alameen. No file under packages/ outside it. alameen/dev/* (seed.mjs, verify steps, features/*.md) may change.
- Project verify skill: .claude/skills/verify/SKILL.md (read it before any live step).
- Commit often with `git -c user.name="Mohamed Dev" -c user.email=vincentvan205ater@gmail.com commit`. No AI attribution lines. Do not push; do not open PRs.

## Order of work
1. Pure code first, no stack: ids, objects, fields, indexes, views, page layouts, `src/vivia/` (sayable, selection, context, readiness), the media-file pure step, all unit tests. In app dir: `yarn lint && yarn typecheck && yarn test` green on each branch, snapshot changes only adding ids. Do U3's two deliberate-failure checks (flip a private field to sayable → sentinel test fails; remove an entry → typecheck fails), revert, paste both outputs in your report.
2. Live work (U1 spike, then live checks of U2/U4/U5/U6 and the verify steps) only when memory allows:
   - Every time before starting the stack: `free -g` must show ≥ 4.5 GB available. If not, do not start; finish everything else and report exactly which live checks remain. Never stop another thread's stack (B6 runs on 3300/3301 and must stay up).
   - Your port block is slot 2: server 3500, front 3501, pg 3532, redis 3579, its own compose project name (e.g. `alameen-b9`); set them per the verify skill (alameen/dev/.env in your worktree).
   - Wrap every heavy step in `flock /home/mohamed/.cache/alameen-tmp/heavy.lock <command>`: `alameen/dev/up.sh`, any front/server build, a full verify, any Playwright run.
   - Prefix commands with `export PATH=~/.local/bin:$PATH TMPDIR=~/.cache/alameen-tmp`. Playwright browsers only from ~/.cache/alameen-playwright.
   - Logins mohamed@alameen.dev / mohamed@alameen.dev, dad@alameen.dev / dad@alameen.dev. Workspace عقارات الأمين.
   - When you finish live work, stop your stack (`alameen/dev/down.sh` for your compose project only), clean ~/.cache/alameen-tmp of your files, stop any chrome you started.
3. U1 spike results decide fallbacks exactly as B9-opus.md U1 says. Record each result.

## Hard invariants (the reviewer checks these first)
B9-opus.md invariants 1-12, plus: the Vivia context excludes Media whose checksum is null; the private list is exactly B9.md answer 2; a duplicate upload leaves one Media, one blob and one Task (deterministic id) naming the kept one; a trashed original is restored.

## Project traps (handle up front)
- /tmp is a 3.9 GB RAM disk: run yarn, nx and builds with TMPDIR=~/.cache/alameen-tmp.
- Memory: 7 GB machine shared by several threads; keep ≥ 2.5 GB available; stack starts only at ≥ 4.5 GB free; never two Twenty builds at once (the flock does this).
- Twenty upstream code stays upstream-shaped: changes only in packages/twenty-apps/alameen and alameen/.
- Arabic UI, RTL on every new screen; user-entered names inside <bdi> in any custom HTML.
- Every record lives in a workspace; no query across workspaces; functions use TWENTY_APP_ACCESS_TOKEN only.
- pid files: never trust a bare pid; check /proc start time and cmdline before killing.
- Verify steps prove the state they claim (signed in = password field gone and a signed-in-only element; deleted = gone after reload).
- Playwright browsers only in ~/.cache/alameen-playwright; never `playwright install` into ~/.cache/ms-playwright.
- Twenty refuses a create/update of more than 200 rows: chunk every bulk write to 200 and test a run over 200 rows.
- App cron functions fire only after Twenty's cron trigger is scheduled (up.sh does it); patterns run in worker local time.
- Test data: names end in (عينة), phones +2010999900xx, fixed `a1a00000-…` ids, no real people or real photos.
- The dev stack has no Twenty dev seed; `node alameen/dev/seed.mjs --ids` prints ids.
- Don't run a manual headless sign-in while verify runs.
- B6a (unmerged) edits listing.object.ts and today/sections.ts: leave both untouched; one line in task-kind.field.ts only.

## Budget
You may spawn 0 agents. Report: per branch, the head SHA, lines changed (`git diff --stat`), tests run with output tails, the U1 results, which live checks passed and which remain, deviations from the plan with reasons, and any new trap a reviewer would catch.
