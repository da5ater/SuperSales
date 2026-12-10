# Al-Amin system (SuperSales)

dir:       /home/mohamed/Personal/alameen
repo:      da5ater/alameen
profile:   personal
base:      develop
release:   main
core:      Twenty's data model and workspace setup (standard objects, metadata, seeds), auth and sessions, the Tauri shell and its backend sidecar, anything that touches the tenant (workspace) boundary
verify:    project verify skill at .claude/skills/verify/ once B2 lands; until then: docker compose (postgres + redis), `npx nx start twenty-server` and `npx nx start twenty-front`, headless Playwright on the front, `npx nx lint` and `npx nx test` on touched projects
handoff:   full send only for now: handoff pages in ~/.claude/orchestrate/alameen/handoffs/<piece>.html (read in the morning, not gated)
inbox:     ~/.claude/orchestrate/alameen/state.json
notebook:  /mnt/c/Users/Mohamed Khater/Desktop/Storage/obsidian-vault/1- resource/projects/current projects/عقارات الأمين
sources:
  - github: label build, milestone "Core"
schedule:  manual
state:     ~/.claude/orchestrate/alameen
traps:     builders handle these up front, reviewers check them first
  - /tmp is a 3.9 GB RAM disk: run yarn, nx and builds with TMPDIR=~/.cache/alameen-tmp or they fail with ENOSPC
  - memory budget: WSL has 7.6 GB of a 15.7 GB laptop and Mohamed works on it too; keep >= 2.5 GB available; at the end of every piece run down.sh unless it is the handoff stack, rm -rf ~/.cache/alameen-tmp/* and /tmp/node-compile-cache, and stop any Playwright/chrome you started
  - this laptop has 7 GB RAM: one piece at a time, one dev server, stop it when done; never run two Twenty builds at once
  - Twenty upstream code stays upstream-shaped: our changes go in clearly named files or modules where possible, so `git merge upstream/main` stays cheap
  - Twenty's own GitHub workflows are heavy; our CI runs only the lean checks for touched projects
  - Arabic UI: right-to-left on every new screen; user-entered names (listing, person, area) render inside <bdi> so Latin names in Arabic pages align right and read as one run
  - every new record lives in a workspace (Twenty's workspace is the tenant); no table or query without the workspace boundary
  - pid files: never trust a bare pid (it is reused after a WSL restart); check /proc start time and cmdline before treating a process as ours or killing it
  - verify steps must prove the state they claim (signed in = password field gone and a signed-in-only element; deleted = gone after reload), never text that also shows behind a modal or in the client cache
  - Playwright browsers live in ~/.cache/alameen-playwright (verify.mjs/loads.mjs default to it); never `playwright install` into the shared ~/.cache/ms-playwright, it prunes revisions other projects use
  - Twenty refuses a create or update of more than 200 rows (QUERY_MAX_RECORDS) and cannot write different values to many rows in one request: chunk every bulk write to 200 and test a run over 200 rows
  - app cron functions fire only after Twenty's cron trigger is scheduled (up.sh does it) and their patterns run in worker local time, not UTC
  - the twenty-front vite build peaks at 4.75-5 GB RSS (measured B3, 2026-12-09) and pushed the machine into 5 GB swap next to a running stack: build the front before up.sh starts the server, or with `NODE_OPTIONS=--max-old-space-size=3072`; never rebuild the front while your stack is up
  - test data never uses real people's names or phone numbers from the Facebook research; sample phones use +2010999900xx
- The dev stack has no Twenty dev seed (no Apple, tim@apple.dev, jony). It has عقارات الأمين (mohamed@alameen.dev = server admin, dad@alameen.dev) plus a hidden test workspace (boundary@alameen.dev). Ids of workspaces, pages and views change on every wipe; `node alameen/dev/seed.mjs --ids` prints them; sample ids `a1a00000-…` are fixed.
- An app can't deactivate or relabel Twenty's standard objects in its manifest: the make-it-ours post-install hook does it through the metadata API; `app.sh --check` reports its drift. Workflow records ignore per-object permissions (WORKFLOWS flag only), so workflow writes go through app.sh's workspace key, not the app role.
- Don't run a manual headless sign-in while verify runs: they share the account and one verify run failed that way.
- Parallel threads share one 7 GB machine: wrap builds, verify and Playwright in `flock ~/.cache/alameen-tmp/heavy.lock <cmd>`, and a script that starts daemons and then exits (up.sh) in `flock -o …` (plain flock lets the daemons inherit the lock and hold it for hours); a server you run in the foreground (serve-front.mjs, a dev server) never goes under flock, even -o, because flock holds the lock until that command exits; start a stack only with >=4.5 GB free; never stop another thread's stack.
- CI runs on pull requests into develop (and pushes to develop); a branch push with no PR runs nothing. A PR touching only packages/twenty-apps/alameen, alameen/, .claude/ or Markdown skips the root install (PR #87).
- A view of an app object must list the object's label field first and visible, or Twenty refuses the whole manifest (INVALID_VIEW_DATA); manifest.spec checks it since B9. Unit tests can't see install-time validators: every piece runs `app.sh` on a live stack before sign-off.
- Any function that writes a Listing (or any record) bumps its updatedAt, which other jobs read as "changed" (B6a match-recent); a verify step that reads updatedAt must wait for those writes to settle.
- Twenty returns an empty or never-set MULTI_SELECT as [], never null (measured B9, 2026-12-09): "not computed yet" can't be read from null; wait on a field the job always sets (B9's readinessSaved waits for viviaReady or a non-empty viviaMissing).
