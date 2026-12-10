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
- Parallel threads share one machine: wrap builds, verify, Playwright and up.sh in `~/.claude/skills/autopilot/heavy.sh <cmd>` (it locks ~/.cache/autopilot/heavy.lock, a link to the old ~/.cache/alameen-tmp/heavy.lock, and keeps daemons from inheriting it), never a hand-written flock; a server you run in the foreground (serve-front.mjs, a dev server) never goes under the lock, because the lock is held until that command exits; start a stack only when `preflight.sh` passes; never stop another thread's stack.
- CI runs on pull requests into develop (and pushes to develop); a branch push with no PR runs nothing. A PR touching only packages/twenty-apps/alameen, alameen/, .claude/ or Markdown skips the root install (PR #87).
- A view of an app object must list the object's label field first and visible, or Twenty refuses the whole manifest (INVALID_VIEW_DATA); manifest.spec checks it since B9. Unit tests can't see install-time validators: every piece runs `app.sh` on a live stack before sign-off.
- Any function that writes a Listing (or any record) bumps its updatedAt, which other jobs read as "changed" (B6a match-recent); a verify step that reads updatedAt must wait for those writes to settle.
- Twenty returns an empty or never-set MULTI_SELECT as [], never null (measured B9, 2026-12-09): "not computed yet" can't be read from null; wait on a field the job always sets (B9's readinessSaved waits for viviaReady or a non-empty viviaMissing).
- A record made with New in Twenty's UI is saved empty first and named afterwards (found B17, 2026-12-10): anything that copies a record's name at create time (an event line, a log) gets '', so read the name later or write the line without it; API-made test records hide this, so test the UI create path too.
- A buyer never matches their own offer (match.ts): a verify step that makes a listing owned by its probe buyer and then expects a Match fails for that reason, not because the job broke (B17).
- Driving Twenty's front in verify or a handoff check (found B6b, 2026-12-10): a relation card's picker id ends `-<field>:<recordId>:…` (match `-calls:`, never `-calls-`); record tabs are `<a data-testid="tab-<id>" href="#<id>">` and the URL hash picks the tab (a JS .click() on the button doesn't); the date picker input has no placeholder (find it by a value with "/"); in Arabic RTL a field's value sits at the right end of its box, so click near `x + width - 30`; Add New on a relation card opens the side panel with its title closed, and its بدون عنوان is the last match on the page, after the card's chip.
- Add New on a relation card sometimes logs `GRAPHQL ERRORS Find<One>…: Record not found` for the record it just made (Twenty reads it once before the create is visible; B6b FindOneCall). The record is saved; verify.mjs allowlists the FindOneCall line with a reason. A new object with a relation card will need the same narrow entry, not a broader pattern.
- A job-only field (broker counts, likelihood) is still editable by hand and the next nightly overwrites the edit; a human decision gets its own field the job never writes (B6b brokerStatus).
- (B4) Identify our own processes by a marker env var AND fall back only to our exact binaries (exe) in our data dir: Valkey's proc title overwrites /proc/<pid>/environ, and "any process with cwd in the data dir" kills the user's terminal sitting in logs/. A pid read from a file (postmaster.pid) is checked against exe and cwd before any signal.
- (orchestrator, 2026-12-10) heavy.lock is for jobs that load the whole machine: installs, `docker build`, up.sh, full verify, Playwright runs, full-repo typecheck or test suites. Linting a few files, one vitest file, `git` and `gh` run WITHOUT the lock: with 9 threads, a single 7-minute image build left one-file eslint and vitest runs waiting 13+ minutes. A docker image build (B98) takes the lock only for the build itself, never for the push or the wait after it.
- (B4) A verify or measure script must exit the moment its stack reports Failed and stop every process it started; a hung run holding heavy.lock blocked B6 and B17 for 10+ minutes. Take heavy.lock per run, not per series.
- (B4) Twenty caches each workspace's application list per process for 10 s (MEMOIZER_TTL_MS): installing right after publishing gets APPLICATION_NOT_FOUND from the post-install hook; app.sh waits 11 s.
- (B4) Twenty loads `.env` from the cwd with override: true and listens on every interface by default: run any extra Twenty process from its own cwd with its own .env, and bind 127.0.0.1.
- (B4) Never drop a database because a state file is missing; only a run that marked itself in-progress (first-run.pending) may recreate what it alone wrote.
- (B4) Desktop shell for testing on Hyprland: test windows go to a headless output via window rules (scripts/lib.mjs), never Mohamed's screen; a rootful Xwayland on his workspace looked like a broken app to him.
- (B4) `git rebase` fails on a branch whose first commit adds a .gitignore for build dirs already on disk (node_modules, target); merge develop in instead (PRs are squash-merged).
- Twenty stores an empty string in a TEXT field as null (found B17-s2, 2026-12-10): a version, key or stamp that can be '' reads back as null, so compare null and '' alike or never write ''.
- A fixed-id upsert (create, then update on a duplicate id) can't reach a soft-deleted row: the create fails as a duplicate and the update matches nothing, silently. Restore the row first (the app role then needs soft delete on that object) and fail when the update touched 0 rows (B17-s2).
- A front component renders through remote-dom, which drops custom data-* attributes: put verify hooks in data-testid (B17-s2).
- An answer to a queued or listed item must carry the version the person saw; re-reading at click time acts on a newer state nobody saw (B17-s2).
- (B98) A VM, container or any daemon started from inside a plain `flock ... -c '... &'` inherits the lock fd and holds heavy.lock for its whole life (B98's qemu blocked 7 sessions 11+ min). Boot daemons outside the lock, or with `flock -o`; check `ls -l /proc/<pid>/fd | grep heavy.lock` is empty after starting one. Also: the box's ufw `limit 22` blocks a burst of ssh calls; scripts that ssh many times must share one ControlMaster connection.
- Rebasing over another piece: never take one side of package.json, seed.mjs or verify.mjs whole (B8 dropped B9's `sharp` that way); merge them line by line, and give each new seed object its own `id(<n>, …)` number (B8 and B9 both took 10 and 11).
- Twenty 2.9 fails the whole install when a record page has a relation card for a one-to-many to an object created in the same install (B8, `pageLayoutWidget create failed`): show it as a table tab instead.
- graphql-tag "fragment with name XFragment already exists" warnings when adding a record from a record-page table tab come from Twenty core (seen on Sightings and DealPayments), not from the app.
- (orchestrator, 2026-12-10) **Memory:** systemd-oomd killed the whole Claude app twice (21:53 and 23:16) when swap passed 90%, because every session's stack runs inside the Claude scope. A user service, `alameen-memguard`, now stops the single biggest test stack when swap passes 75% or available RAM drops under 1.2 GB; its log is `~/.cache/alameen-tmp/memguard.log`. If your stack died, check that log before debugging, then re-run up.sh. Rules: start a stack only with ≥6 GB available, and don't lower that bar. Bring your stack down (`down.sh`, data kept) whenever you will wait more than ~10 minutes (CI, queued verifier, waiting on the lock or on Mohamed), and bring it back up when you need it.
