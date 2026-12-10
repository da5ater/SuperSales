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

Starts Postgres and Redis (docker compose, project `alameen-dev`, named volume), writes `packages/twenty-server/.env` and `packages/twenty-front/.env`, compares a source stamp (the `packages/` tree, tracked changes and the contents of untracked files) with the stamp each running build was made from. When it differs, or with `--rebuild`, it stops the affected services first (server and worker together, since they share `dist`; the front alone), rebuilds, runs migrations and restarts them, so a verify run never exercises old code. It does not use Twenty's dev seed. On first run (an empty database) `alameen/dev/create-workspaces.cjs` makes two workspaces through Twenty's own sign-up and activation services, the path a first sign-up on a production server takes (Twenty's prefill, then the pre-installed apps): first the hidden test workspace مساحة اختبار (`boundary@alameen.dev`, read only by the `workspace-boundary` step), then ours, عقارات الأمين (`mohamed@alameen.dev`). Ours must be the newer one: single-workspace Twenty signs everyone into the newest workspace. Sign-up on a server that has a workspace needs multi-workspace, which the server env keeps off; the script turns it on in its own config service only. Every run then checks the database holds exactly those two workspaces, both active, ours the newest, and otherwise stops and says to wipe (a database from Twenty's dev seed fails here too). After `app.sh`, `alameen/dev/seed.mjs` brings عقارات الأمين to its known state through the API: on its first run Mohamed signs in and finishes Twenty's onboarding with the calls its pages make and Dad (`dad@alameen.dev`) joins through the invite link; `CALL_ASSIGNEE_EMAIL` is set to Dad when empty; and our sample (2 areas, 3 offices, one شريك, one عادي and one with a Latin name (`Delta Homes (عينة)`, the `<bdi>` case), 3 people, 3 properties, 3 listings, one of them stale, 3 sightings; every name ends in (عينة), phones +2010999900xx) is created by fixed ids (`a1a00000-0000-4000-8000-…`) only where no row with that id exists, live or in the trash. When it created a row it runs both jobs, so the stale listing has its call task on اليوم. Logins live in `alameen/dev/accounts.json`. It starts server, worker and a static server for the front, waits until each answers, then runs `alameen/dev/app.sh` (below) and prints URLs and login. Ready means: server `/healthz` answers, the front serves, worker pid is alive, and both workspaces exist. The first run after a wipe takes about 150 seconds with current builds (about 8 minutes when it must build both); later runs take seconds. Idempotent: running it with everything up and current changes nothing, `seed.mjs` included (it signs nobody in once Dad and the verify login are members).

Dev login (workspace عقارات الأمين): `mohamed@alameen.dev` / `mohamed@alameen.dev`; Dad: `dad@alameen.dev` / `dad@alameen.dev`. Both are Arabic (`ar-SA`). Verify signs in as `verify@alameen.dev` / `verify@alameen.dev` (حساب الاختبار, Admin, English), which `seed.mjs` adds through the invite link once, so the English selectors hold and a run never changes Mohamed's language; the app opens in Arabic before sign-in, so its sign-in step opens `/welcome?locale=en` (`features/rtl.md`). `mohamed@alameen.dev` is also the server admin (Settings > Admin Panel). `up.sh` prints both and a sign-in link, `/welcome?email=mohamed%40alameen.dev`, that fills in the email. Twenty's own prefill (`SIGN_IN_PREFILLED`) only knows its seed's `tim@apple.dev` (hardcoded in `useSignInUpForm.ts`), so `up.sh` turns it off. `alameen/dev/workspace-id.sh ours|test` prints a workspace's id (it differs per database); `node alameen/dev/seed.mjs --ids` prints the login, the اليوم page id and the sample's ids.

The source stamp leaves out `packages/twenty-apps`: neither build reads it. Our `alameen` app there (Property, Sighting, Listing, Area) ships through `alameen/dev/app.sh`: it builds the app, publishes it when the `version` in its `package.json` went up (and refuses a changed app at the same version), flags it pre-installed so new workspaces get it, and installs it on every workspace that lacks it. `app.sh --check` only reports. A workspace "holds records" when it is active or suspended and has a schema (a sign-up whose activation never finished has none). The registration lives in عقارات الأمين. The app's post-install function `make-it-ours` also changes Twenty's own objects, fields, record-page cards and menu (`features/make-it-ours.md`); `--check` runs it as a dry run on each workspace and fails on any write it would make, and `app.sh` runs it for real where it would, so a hand edit is fixed without a version bump. `--check` is read-only: it signs only API keys that exist (a workspace with none is a warning, its drift unchecked) and warns about Twenty's sample records still live; `app.sh` also trashes Twenty's sample workflow.

The app's jobs are cron logic functions (area-price-rollup nightly, listing-freshness daily, match-recent every five minutes, match-nightly at 03:47). They run in the worker on Twenty's LOCAL driver (the default when `NODE_ENV=development`, which `up.sh` keeps), and only while Twenty's per-minute `CronTriggerCronJob` is scheduled in Redis; a new database never schedules it, so `up.sh` does (`cron:trigger:start-cron-trigger`, only that cron) and `app.sh --check` fails without it. `node .claude/skills/verify/jobs-at-scale.mjs create|run <job>|state|clear|remove` runs both jobs over 250 stale listings (past Twenty's 200-row write limit) and prints each run's calls and time; `match-create [buyers] [listings]|run match-nightly|match-state|match-touch|match-remove` builds a match backlog (every pair fits), samples the worker's RSS and Redis during a run, and shows how many Matches each probe buyer holds. A dev API key gets 100 requests a minute; the script waits out the limit. `run <job> <isoTime>` passes `{ now }`, which the match jobs take as their clock. To run a job now, call the metadata mutation `executeOneLogicFunction(input: { id, payload: {} })` with a workspace key from `workspace-key.sh`; `id` comes from the metadata query `findManyLogicFunctions { id name }` in that workspace. The verify steps for the jobs do this.

## Doctor

    node .claude/skills/verify/verify.mjs --doctor

Read-only, creates no files or directories. Checks the server health endpoint, the front, that the server, worker and front processes are alive, that neither build is stale (a stale build counts as a failure), and `app.sh --check`: every workspace that holds records has the alameen app at the current version with all its objects, fields, indexes and views (Twenty records a version even when its upgrade failed). Exit 3 with the fix when not, including when `alameen/dev/.env` is missing (the stack was never started). Run it first whenever anything looks off. `alameen/dev/status.sh` prints the same processes plus memory.

## Drive

    node .claude/skills/verify/verify.mjs [--only <step>[,<step>...]]   # an unknown step name exits 2 and lists the names

Sign-in passes only when the password field is gone and the signed-in shell is visible; a wrong password fails at `sign-in`. `VERIFY_PASSWORD=x` overrides the password to prove that. Headless chromium through the repo's own `playwright` package. Steps are the `STEPS` list in `verify.mjs` (`sign-in`, `open-people`, `create-person`, `person-in-table`, `open-record`, `delete-person`), then the listings steps from `listings.mjs` (`open-listings`, `create-property`, `add-sightings`, `create-listing`, `listing-rent-and-papers`, `four-proofs-view`, `four-proofs-inside-licence`, `area-price-rollup`, `listing-freshness`, `workspace-boundary`, `cleanup-listings`; see `features/listings.md`), then the make-it-ours steps from `make-it-ours.mjs` (`sidebar-order`, `no-opportunities`, `offices-fields`, `today-calls-due`, `call-assignee`, `hook-second-run`, `cleanup-make-it-ours`; see `features/make-it-ours.md`). Then the leads steps from `leads.mjs` (`leads-buyers-board`, `leads-stage-move`, `leads-sellers-board`, `wish-with-areas`, `wish-auto-match`, `wish-no-match`, `sighting-match`, `match-lookback-edge`, `match-nightly`, `today-follow-ups`, `match-lost-buyer`, `match-property-moved`, `cleanup-leads`; see `features/leads.md`), then the events steps from `events.mjs` (`events-stage-change`, `events-listing-created`, `events-match-created`, `events-replay`, `cleanup-events`; see `features/events.md`; `events-load.mjs` measures the triggers), then `arabic-rtl` from `rtl.mjs` (`features/rtl.md`; `--only sign-in,arabic-rtl`). `api.mjs` holds the GraphQL, metadata, run-a-job and remove-events helpers the steps use; `node --test .claude/skills/verify/api.test.mjs` checks them against a faked Twenty, no stack needed. Add a step by appending `{ name, run({ page, expect }) }`. Selectors are role, text and placeholder based; Twenty hides zero-width characters in some placeholders, so use the `zw()` helper for those. Steps share one browser session, so `--only` needs the steps a step depends on: `--only sign-in,sidebar-order`, `--only sign-in,today-calls-due,call-assignee`.

Every run uses a unique person name (`Verify Probe<millis>`) and probe names (`عقار تجربة <millis>` and so on) and soft-deletes them and their events in الأحداث (`removeEventsAbout` in `api.mjs`), so reruns leave no visible test data. `alameen/dev/workspace-key.sh <workspaceId>` prints a dev API-key JWT for a workspace (minted from `APP_SECRET`), creating a "dev probe key" there the first time; the boundary step reads the test workspace with it. Never use real people in new steps; sample phones use `+2010999900xx`.

The run also fails on any browser console error, page error, failed request, HTTP 4xx/5xx, or GraphQL response whose body has an `errors` array (Twenty returns those with HTTP 200), except entries in `ALLOWED_CONSOLE_ERRORS` in `verify.mjs`, each with a written reason. Add to that list only with a reason.

Playwright 1.60 wants chromium revision 1223. `verify.mjs` and `loads.mjs` use their own browser folder, `~/.cache/alameen-playwright`, so installing never prunes another project's browsers from the shared `~/.cache/ms-playwright`. If it is missing: `PLAYWRIGHT_BROWSERS_PATH=~/.cache/alameen-playwright PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright install chromium`. The override is needed on Ubuntu 26.04 and the scripts set it themselves there.

## Evidence

Each run writes screenshots to `alameen/dev/.run/verify/<timestamp>/` (gitignored, never removed by `down.sh`). A failing step adds `FAIL-<step>.png`. Read the screenshot before guessing. Proof standards: drive the real UI path, no internal setters; the person must survive a page reload (server-saved); the final step reloads the page after the delete and checks the row is gone from the server's answer. For a new feature, add steps that exercise it through the UI and check a side effect (for example the row after reload, or a GraphQL read), not just the click.

The script ends by printing `status.sh`: RSS of server, worker and front processes plus `docker stats` for the containers, and a total.

## Backup and baseline

`alameen/dev/backup.sh [--test-restore]` dumps the database and local file storage to `alameen/dev/.run/backups/<timestamp>/`; with `--test-restore` it restores into a scratch database, checks the person count of عقارات الأمين, and drops it. `alameen/dev/baseline.sh` remeasures cold start, idle RAM and p95 load times (numbers and methods in `features/stack.md`).

## Cleanup

    alameen/dev/down.sh          # stops what up.sh started, keeps data
    alameen/dev/down.sh --wipe   # also deletes the database volume

Pid files hold the pid plus its process start time. A process is stopped only when pid, start time and command line (`dist/main.js`, the queue worker, `serve-front.mjs`) all match; a reused or foreign pid is treated as not running and left alone. Never kills by name. Evidence in `alameen/dev/.run/verify/` stays. Always run `down.sh` before ending a session.

## Gotchas

- Each `up.sh` rewrites both package `.env` files from `.example` plus `alameen/dev/.env`. Do not hand-edit them.
- The server reads `NODE_PORT`, not `PORT`.
- The data is our sample only: no Twenty demo objects (Pets, Rockets…), no Apple. Twenty's own prefilled samples (companies, people, opportunities, My First Dashboard, the workflow "Create company when adding a new person") sit in the trash, moved there by make-it-ours and `app.sh`. Twenty makes whoever signs up first the server admin (the hidden `boundary@alameen.dev`); `up.sh` moves it to the login flagged `serverAdmin` in `accounts.json` (`mohamed@alameen.dev`) and off everyone else, every run. Logos load from the external twenty-icons.com and need internet.
- `down.sh --wipe` then `up.sh` is the only way to a fresh workspace; never point `create-workspaces.cjs` at a database that has one (it refuses).
- Logs: `alameen/dev/.run/{server,worker,front}.log`, builds in `build-*.log`, workspace sign-up in `db-init.log`, the sample in `seed.log`.

Feature map: [features/README.md](features/README.md).
