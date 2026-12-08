---
name: verify
description: Verify the Al-Amin CRM (Twenty CRM in this repo) works by driving its web front headless with Playwright the way a user does - sign in, People, create a person, see it, open it. Use after any change to packages/ or alameen/, before claiming a piece is done.
---

# Verify Al-Amin

Surface: the Twenty web UI at `http://localhost:$FRONT_PORT`, backed by the Twenty server, worker, Postgres and Redis. Everything is driven through the browser. Ports live in `alameen/dev/.env` (defaults: front 3301, server 3300, pg 3332, redis 3379; another worktree uses 3300 + 100 x slot).

Run all commands from the repo root. Prefix every yarn, nx or node command that builds or runs Playwright with:

    export PATH=~/.local/bin:$PATH TMPDIR=~/.cache/alameen-tmp

(`/tmp` is a 3.9 GB RAM disk and fills up; yarn 4 lives in `~/.local/bin`.) One stack at a time: the machine has 7 GB RAM, the whole stack measures about 1.9 GB.

## Launch

    alameen/dev/up.sh

Starts Postgres and Redis (docker compose, project `alameen-dev`, named volume), writes `packages/twenty-server/.env` and `packages/twenty-front/.env`, compares a source stamp (the `packages/` tree, tracked changes and the contents of untracked files) with the stamp each running build was made from. When it differs, or with `--rebuild`, it stops the affected services first (server and worker together, since they share `dist`; the front alone), rebuilds, runs migrations and restarts them, so a verify run never exercises old code. It creates and seeds the database with Twenty's own dev seed on first run and then checks that the Apple workspace and `tim@apple.dev` exist (Twenty's seed command can exit 0 after failing). It starts server, worker and a static server for the front, waits until each answers, then runs `alameen/dev/app.sh` (below) and prints URLs and login. Ready means: server `/healthz` answers, the front serves, worker pid is alive, and the seed workspace exists. The first run after a wipe builds both (about 8 minutes); later runs take seconds. Idempotent: running it with everything up and current changes nothing.

Dev login (Twenty's seed, workspace "Apple"): `tim@apple.dev` / `tim@apple.dev`.

The source stamp leaves out `packages/twenty-apps`: neither build reads it. Our `alameen` app there (Property, Sighting, Listing, Area) ships through `alameen/dev/app.sh`: it builds the app, publishes it when the `version` in its `package.json` went up (and refuses a changed app at the same version), flags it pre-installed so new workspaces get it, and installs it on every workspace that lacks it. `app.sh --check` only reports. A workspace "holds records" when it is active or suspended and has a schema; the seed's Empty3 and Empty4 have none. The app's post-install function `make-it-ours` also changes Twenty's own objects, fields, record-page cards and menu (`features/make-it-ours.md`); `--check` runs it as a dry run on each workspace and fails on any write it would make, and `app.sh` runs it for real where it would, so a hand edit is fixed without a version bump. `--check` is read-only: it signs only API keys that exist (a workspace with none is a warning, its drift unchecked) and warns about Twenty's sample records still live; `app.sh` also trashes Twenty's sample workflow.

The app's jobs are cron logic functions (area-price-rollup nightly, listing-freshness daily). They run in the worker on Twenty's LOCAL driver (the default when `NODE_ENV=development`, which `up.sh` keeps), and only while Twenty's per-minute `CronTriggerCronJob` is scheduled in Redis; Twenty's seed never schedules it, so `up.sh` does (`cron:trigger:start-cron-trigger`, only that cron) and `app.sh --check` fails without it. `node .claude/skills/verify/jobs-at-scale.mjs create|run <job>|state|clear|remove` runs both jobs over 250 stale listings (past Twenty's 200-row write limit) and prints each run's calls and time. To run a job now, call the metadata mutation `executeOneLogicFunction(input: { id, payload: {} })` with a workspace key from `workspace-key.sh`; `id` comes from the metadata query `findManyLogicFunctions { id name }` in that workspace. The verify steps for the jobs do this.

## Doctor

    node .claude/skills/verify/verify.mjs --doctor

Read-only, creates no files or directories. Checks the server health endpoint, the front, that the server, worker and front processes are alive, that neither build is stale (a stale build counts as a failure), and `app.sh --check`: every workspace that holds records has the alameen app at the current version with all its objects, fields, indexes and views (Twenty records a version even when its upgrade failed). Exit 3 with the fix when not, including when `alameen/dev/.env` is missing (the stack was never started). Run it first whenever anything looks off. `alameen/dev/status.sh` prints the same processes plus memory.

## Drive

    node .claude/skills/verify/verify.mjs [--only <step>[,<step>...]]   # an unknown step name exits 2 and lists the names

Sign-in passes only when the password field is gone and the signed-in shell is visible; a wrong password fails at `sign-in`. `VERIFY_PASSWORD=x` overrides the password to prove that. Headless chromium through the repo's own `playwright` package. Steps are the `STEPS` list in `verify.mjs` (`sign-in`, `open-people`, `create-person`, `person-in-table`, `open-record`, `delete-person`), then the listings steps from `listings.mjs` (`open-listings`, `create-property`, `add-sightings`, `create-listing`, `listing-rent-and-papers`, `four-proofs-view`, `four-proofs-inside-licence`, `area-price-rollup`, `listing-freshness`, `workspace-boundary`, `cleanup-listings`; see `features/listings.md`), then the make-it-ours steps from `make-it-ours.mjs` (`sidebar-order`, `no-opportunities`, `offices-fields`, `today-calls-due`, `call-assignee`, `hook-second-run`, `cleanup-make-it-ours`; see `features/make-it-ours.md`). `api.mjs` holds the GraphQL, metadata and run-a-job helpers both use. Add a step by appending `{ name, run({ page, expect }) }`. Selectors are role, text and placeholder based; Twenty hides zero-width characters in some placeholders, so use the `zw()` helper for those. Steps share one browser session, so `--only` needs the steps a step depends on: `--only sign-in,sidebar-order`, `--only sign-in,today-calls-due,call-assignee`.

Every run uses a unique person name (`Verify Probe<millis>`) and probe names (`عقار تجربة <millis>` and so on) and soft-deletes them, so reruns leave no visible test data. `alameen/dev/workspace-key.sh <workspaceId>` prints a dev API-key JWT for a workspace (minted from `APP_SECRET`), creating a "dev probe key" there the first time; the boundary step reads YCombinator with it. Never use real people in new steps; sample phones use `+2010999900xx`.

The run also fails on any browser console error, page error, failed request, HTTP 4xx/5xx, or GraphQL response whose body has an `errors` array (Twenty returns those with HTTP 200), except entries in `ALLOWED_CONSOLE_ERRORS` in `verify.mjs`, each with a written reason. Add to that list only with a reason.

Playwright 1.60 wants chromium revision 1223. `verify.mjs` and `loads.mjs` use their own browser folder, `~/.cache/alameen-playwright`, so installing never prunes another project's browsers from the shared `~/.cache/ms-playwright`. If it is missing: `PLAYWRIGHT_BROWSERS_PATH=~/.cache/alameen-playwright PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright install chromium`. The override is needed on Ubuntu 26.04 and the scripts set it themselves there.

## Evidence

Each run writes screenshots to `alameen/dev/.run/verify/<timestamp>/` (gitignored, never removed by `down.sh`). A failing step adds `FAIL-<step>.png`. Read the screenshot before guessing. Proof standards: drive the real UI path, no internal setters; the person must survive a page reload (server-saved); the final step reloads the page after the delete and checks the row is gone from the server's answer. For a new feature, add steps that exercise it through the UI and check a side effect (for example the row after reload, or a GraphQL read), not just the click.

The script ends by printing `status.sh`: RSS of server, worker and front processes plus `docker stats` for the containers, and a total.

## Backup and baseline

`alameen/dev/backup.sh [--test-restore]` dumps the database and local file storage to `alameen/dev/.run/backups/<timestamp>/`; with `--test-restore` it restores into a scratch database, checks the Apple person count, and drops it. `alameen/dev/baseline.sh` remeasures cold start, idle RAM and p95 load times (numbers and methods in `features/stack.md`).

## Cleanup

    alameen/dev/down.sh          # stops what up.sh started, keeps data
    alameen/dev/down.sh --wipe   # also deletes the database volume

Pid files hold the pid plus its process start time. A process is stopped only when pid, start time and command line (`dist/main.js`, the queue worker, `serve-front.mjs`) all match; a reused or foreign pid is treated as not running and left alone. Never kills by name. Evidence in `alameen/dev/.run/verify/` stays. Always run `down.sh` before ending a session.

## Gotchas

- Each `up.sh` rewrites both package `.env` files from `.example` plus `alameen/dev/.env`. Do not hand-edit them.
- The server reads `NODE_PORT`, not `PORT`.
- Seeded data has about 1200 people and 600 companies, plus Twenty's demo objects (Pets, Rockets). Company logos load from the external twenty-icons.com and need internet.
- Logs: `alameen/dev/.run/{server,worker,front}.log`, builds in `build-*.log`, seed in `db-init.log`.

Feature map: [features/README.md](features/README.md).
