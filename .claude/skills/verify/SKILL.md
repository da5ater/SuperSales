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

Starts Postgres and Redis (docker compose, project `alameen-dev`, named volume), writes `packages/twenty-server/.env` and `packages/twenty-front/.env`, compares a source stamp (the `packages/` tree, tracked changes and the contents of untracked files) with the stamp each running build was made from. When it differs, or with `--rebuild`, it stops the affected services first (server and worker together, since they share `dist`; the front alone), rebuilds, runs migrations and restarts them, so a verify run never exercises old code. It does not use Twenty's dev seed. On first run (an empty database) `alameen/dev/create-workspaces.cjs` makes two workspaces through Twenty's own sign-up and activation services, the path a first sign-up on a production server takes (Twenty's prefill, then the pre-installed apps): first the hidden test workspace مساحة اختبار (`boundary@alameen.dev`, read only by the `workspace-boundary` step), then ours, عقارات الأمين (`mohamed@alameen.dev`). Ours must be the newer one: single-workspace Twenty signs everyone into the newest workspace. Sign-up on a server that has a workspace needs multi-workspace, which the server env keeps off; the script turns it on in its own config service only. Every run then checks the database holds exactly those two workspaces, both active, ours the newest, and otherwise stops and says to wipe (a database from Twenty's dev seed fails here too). After `app.sh`, `alameen/dev/seed.mjs` brings عقارات الأمين to its known state through the API: on its first run Mohamed signs in and finishes Twenty's onboarding with the calls its pages make and Dad (`dad@alameen.dev`) joins through the invite link; `CALL_ASSIGNEE_EMAIL` is set to Dad when empty.

A fresh dev workspace has 7 sample people, 2 areas, 3 offices (including the partner and `Delta Homes (عينة)` for the `<bdi>` check), 3 properties, 3 listings (one stale), 3 sightings, 2 viewings, 3 deals, 5 payments, 4 calls (including the Vivia conversation), 2 proposals and 2 variables. One variable links to two deals and one call.

- أحمد referred both buyers. هالة declined the house rental. Her answered call links to the completed flat viewing, with one recorded qualification between them. سلمى accepted the land offer. Her future video viewing remains booked. The closed land sale has EGP 10,000 in buyer commission and EGP 30,000 in seller commission. The EGP 100,000 deposit is separate. The original EGP 5,000 referral reward for أحمد has no confirmed terms.
- The seller-only flat sale links to the partner office, which received an EGP 10,000 payout. The fifth payment covers the tenant’s agreed fee on the rental.

The sample uses fixed numbered IDs and deterministic `sampleId` values, including `sampleId('buyer-history', 'landBuyer')` for سلمى. The seed skips existing rows, including edits and trash. Older samples retain their original links. Follow the [fresh workspace instructions](features/reports.md#buyer-history-sample) to review the two buyers separately. After creating rows, the seed runs listing-freshness, deal-money, area-price-rollup, match-nightly and nurture so the stale listing has its call task on اليوم and the deals show their money.

Logins live in `alameen/dev/accounts.json`. It starts server, worker and a static server for the front, waits until each answers, then runs `alameen/dev/app.sh` (below) and prints URLs and login. Ready means: server `/healthz` answers, the front serves, worker pid is alive, and both workspaces exist. The first run after a wipe takes about 150 seconds with current builds (about 8 minutes when it must build both); later runs take seconds. Idempotent: running it with everything up and current changes nothing, `seed.mjs` included (it signs nobody in once Dad and the verify login are members).

Dev login (workspace عقارات الأمين): `mohamed@alameen.dev` / `mohamed@alameen.dev`; Dad: `dad@alameen.dev` / `dad@alameen.dev`. Both are Arabic (`ar-SA`). Verify signs in as `verify@alameen.dev` / `verify@alameen.dev` (حساب الاختبار, Admin, English), which `seed.mjs` adds through the invite link once, so the English selectors hold and a run never changes Mohamed's language; the app opens in Arabic before sign-in, so its sign-in step opens `/welcome?locale=en` (`features/rtl.md`). `mohamed@alameen.dev` is also the server admin (Settings > Admin Panel). `up.sh` prints both and a sign-in link, `/welcome?email=mohamed%40alameen.dev`, that fills in the email. Twenty's own prefill (`SIGN_IN_PREFILLED`) only knows its seed's `tim@apple.dev` (hardcoded in `useSignInUpForm.ts`), so `up.sh` turns it off. `alameen/dev/workspace-id.sh ours|test` prints a workspace's id (it differs per database); `node alameen/dev/seed.mjs --ids` prints the login, the اليوم page id and the sample's ids.

The source stamp covers what a build reads and nothing that depends on the worktree: the `packages/` tree (minus the sibling app, `packages/twenty-apps` and `packages/alameen-desktop`), the root `package.json`, `yarn.lock`, `nx.json`, `tsconfig.base.json`, `.yarnrc.yml`, `.nvmrc` and `.yarn/patches`, the node major version and CPU, and for the front its `.env` without the port and server URL (no source reads those at build time; `serve-front.mjs` hands the server URL over at run time).

Before preparing a live stack, run `bash alameen/dev/build-plan.sh`. It reads the checkout and local artifacts without installing dependencies or starting services. Each target reports `reuse` for verified installed outputs, `restore` for a verified local cache entry, or `fetch-or-build` when neither matches. The last case still checks the shared CI cache during startup. Always use normal startup to recheck the result and install the app. Changes to the two barrel generators use Node's transformed JavaScript and the generated files in the source tree. Treat a missing receipt, changed dependency, changed build environment or damaged output as a miss.

Builds are shared between worktrees. After a build, `up.sh` copies its output (and the `dist` folders of the projects it builds first) into `~/.cache/alameen-builds/<server|front>/<stamp>/` (override with `ALAMEEN_BUILD_CACHE`; copy-on-write on btrfs). A stale build whose stamp is in the cache is copied back instead of rebuilt and logs `reused <server|front> build <stamp>`, which takes seconds. `--rebuild` always builds and replaces the entry. The newest 3 entries per package are kept; an entry is written by renaming a finished temp folder and guarded by a lock file per entry, so two `up.sh` runs cannot corrupt one. When this machine has no entry for the stamp, `up.sh` first fetches the one CI published: the `Shared builds` workflow (`.github/workflows/builds.yaml`) builds both packages on every develop push whose stamp is new and uploads each entry as the artifact `build-<server|front>-<stamp>`; `build-cache.sh` downloads it with the `gh` token (artifacts from develop runs only) and logs `fetching <server|front> build <stamp> from CI`. On a fresh cloud session each target restores only after its receipt and downloaded contents match. Older cache entries without proof require a first build. `ALAMEEN_BUILD_FETCH=0` turns the fetch off. Code is in `alameen/dev/build-cache.sh` and `build-outputs.mjs`.

The source stamp leaves out `packages/twenty-apps`: neither build reads it. Our `alameen` app there (Property, Sighting, Listing, Area) ships through `alameen/dev/app.sh`: it builds the app, publishes it when the app changed (a dev stack under a derived `x.y.z-dev.N` above its last publish, so a feature PR never bumps the `version` in its `package.json`; only the release does, and the box refuses a changed app at the same version), flags it pre-installed so new workspaces get it, and installs it on every workspace that lacks it. `app.sh --check` only reports. A workspace "holds records" when it is active or suspended and has a schema (a sign-up whose activation never finished has none). The registration lives in عقارات الأمين. The app's post-install function `make-it-ours` also changes Twenty's own objects, fields, record-page cards and menu (`features/make-it-ours.md`); `--check` runs it as a dry run on each workspace and fails on any write it would make, and `app.sh` runs it for real where it would, so a hand edit is fixed without a version bump. `--check` is read-only: it signs only API keys that exist (a workspace with none is a warning, its drift unchecked) and warns about Twenty's sample records still live; `app.sh` also trashes Twenty's sample workflow.

The app's jobs are cron logic functions (area-price-rollup nightly, listing-freshness daily, match-recent every five minutes, match-nightly at 03:47, broker-recent every five minutes one minute after match-recent, broker-nightly at 03:17, lead-lifecycle daily at 06:15, nurture daily at 06:45, office-nightly at 03:27, variable-rows every five minutes). They run in the worker on Twenty's LOCAL driver (the default when `NODE_ENV=development`, which `up.sh` keeps), and only while Twenty's per-minute `CronTriggerCronJob` is scheduled in Redis; a new database never schedules it, so `up.sh` does (`cron:trigger:start-cron-trigger`, only that cron) and `app.sh --check` fails without it. `node .claude/skills/verify/jobs-at-scale.mjs create|run <job>|state|clear|remove` runs both jobs over 250 stale listings (past Twenty's 200-row write limit) and prints each run's calls and time; `match-create [buyers] [listings]|run match-nightly|match-state|match-touch|match-remove` builds a match backlog (every pair fits), samples the worker's RSS and Redis during a run, and shows how many Matches each probe buyer holds. `lead-create [buyers]|run lead-lifecycle|lead-remove` makes 250 buyers silent for three days, so the first lead-lifecycle run nudges all of them and the second writes none. `broker-create [posters]|run broker-nightly|broker-remove` makes 250 posters (three group posts each of the same three flats), so the first broker-nightly writes all of them in updates of 200 and the second writes none. A dev API key gets 100 requests a minute; the script waits out the limit. `run <job> <isoTime>` passes `{ now }`, which the match jobs take as their clock. To run a job now, call the metadata mutation `executeOneLogicFunction(input: { id, payload: {} })` with a workspace key from `workspace-key.sh`; `id` comes from the metadata query `findManyLogicFunctions { id name }` in that workspace. The verify steps for the jobs do this.

## Doctor

    node .claude/skills/verify/verify.mjs --doctor

Read-only, creates no files or directories. Checks the server health endpoint, the front, that the server, worker and front processes are alive, that neither build is stale (a stale build counts as a failure), and `app.sh --check`: every workspace that holds records has the alameen app at the current version with all its objects, fields, indexes and views (Twenty records a version even when its upgrade failed). Exit 3 with the fix when not, including when `alameen/dev/.env` is missing (the stack was never started). Run it first whenever anything looks off. `alameen/dev/status.sh` prints the same processes plus memory.

## Drive

    node .claude/skills/verify/verify.mjs [--only <step>[,<step>...] | --changed [<base>] | --full] [--plan]   # an unknown step name exits 2 and lists the names

Use the affected plan for development and landing. Preview it before setup. Run the full catalog only on explicit request or for a mandatory check.

### Run only what changed

    node .claude/skills/verify/verify.mjs --changed [<base>]

Reads `git diff --name-only <base>...HEAD` plus uncommitted and untracked files (`<base>` defaults to `origin/develop`; `<a>...<b>` is taken as that range), maps each file to step groups with `scope-map.mjs`, and runs `sign-in` plus those groups' steps in list order. It prints which file mapped to which groups and why, then the steps. `--plan` prints the same and stops, with no stack needed.

- A group is one feature: `people` (in `verify.mjs`) and every step module that registers itself (below), one `features/*.md` each. `--plan` with an unknown `--only` name lists every step.
- In a fix round pass the commit you last ran green as `<base>` (`--changed <sha>`), or `--changed HEAD` for uncommitted work only; the default base re-selects the whole piece.
- A shared or unmapped change prints every uncertain file and the known consumers. The full catalog is an upper bound. Automatic execution stops before setup. Inspect the diff, include the affected consumers, a failure case and cleanup, then preview and run that union with `--only`. Keep unresolved risk open.
- Docs, unit tests and CI config only: it runs `sign-in` and says "no step group is affected".
- A change to one step file runs that step's group. A version bump alone, an added id, app variable or module entry, and registering a new step module in `verify.mjs` are not changes to other features.
- Correct a missing consumer in the map and add a regression case. Reuse matching proof and recheck the affected union on the actual landing revision.

### After merging develop in

    node .claude/skills/verify/verify.mjs --after-base-merge [<merge commit>]

For a clean merge of develop into a piece whose verify was green before it. `<merge commit>` defaults to `HEAD` and must have two parents. It maps the piece's own changes (develop's parent to the merge) and what the merge brought in (the piece's parent to the merge) to groups as `--changed` does, and runs `sign-in` plus only the groups both sides affect; each side alone was verified already. A side that needs the full pass counts as every group; two uncertain sides need explicit scope review. A merge that conflicted in code gets `--changed` and a fresh verifier instead. `--plan` prints the selection and stops.


A new feature adds one step module and edits no shared list. The module ends with

    export const group = { name: 'my-feature', order: 230, steps: myFeatureSteps, scope: [{ glob: 'packages/twenty-apps/alameen/src/views/my-feature.view.ts', why: 'its view' }] };

`groups.mjs` finds every `.mjs` here that exports `group`: `name` is the feature (`features/<name>.md`, and the file must be `<name>.mjs`), `order` places it in the full pass after `people` (ties run by name; the existing groups use 10 to 220 in steps of 10), `steps({ FRONT, SERVER, DEV, shot, zw })` returns its steps, with an optional `cleanup()` that a failed run calls, and `scope` lists the app files only this feature reads. Its step file maps to its group by itself. A scope row adds the group to whatever `scope-map.mjs` gives that file, so a feature that also reads a shared file names it in its own `scope` instead of widening the shared row. Rows in `scope-map.mjs` are for files several features share (a shared library takes the groups of everything that imports it). List the steps in `features/<name>.md`, not here. `node --test .claude/skills/verify/scope.test.mjs` checks the map and the registry without a stack: every group exists and registers once, every file of the app and of this skill is mapped, and no file is narrower than a file that imports it.

Sign-in passes only when the password field is gone and the signed-in shell is visible; a wrong password fails at `sign-in`. `VERIFY_PASSWORD=x` overrides the password to prove that. Headless chromium through the repo's own `playwright` package. Steps run in group order: `people` from `verify.mjs` (`sign-in`, `open-people`, `create-person`, `person-in-table`, `open-record`, `delete-person`), then each registered module's steps; each `features/<name>.md` names its steps (`today.mjs` holds the queue helpers several step files share, `events-load.mjs` measures the triggers, the posts steps need `ffmpeg`). `api.mjs` holds the GraphQL, metadata, run-a-job, remove-events and wait-for-the-server (`untilSaved`, `untilServer`) helpers the steps use; `node --test .claude/skills/verify/api.test.mjs` checks them against a faked Twenty, no stack needed. Add a step by appending `{ name, run({ page, expect }) }` to its module. Selectors are role, text and placeholder based; Twenty hides zero-width characters in some placeholders, so use the `zw()` helper for those. Steps share one browser session, so `--only` needs the steps a step depends on: `--only sign-in,sidebar-order`, `--only sign-in,today-calls-due,call-assignee`, `--only sign-in,arabic-rtl`.

Every run uses a unique person name (`Verify Probe<millis>`) and probe names (`عقار تجربة <millis>` and so on) and soft-deletes them and their events in الأحداث (`removeEventsAbout` in `api.mjs`), so reruns leave no visible test data. `alameen/dev/workspace-key.sh <workspaceId>` prints a dev API-key JWT for a workspace (minted from `APP_SECRET`), creating a "dev probe key" there the first time; the boundary step reads the test workspace with it. Never use real people in new steps; sample phones use `+2010999900xx`.

The run also fails on any browser console error, page error, failed request, HTTP 4xx/5xx, or GraphQL response whose body has an `errors` array (Twenty returns those with HTTP 200), except entries in `ALLOWED_CONSOLE_ERRORS` in `verify.mjs`, each with a written reason. Add to that list only with a reason.

Playwright 1.60 wants chromium revision 1223. `verify.mjs` and `loads.mjs` use their own browser folder, `~/.cache/alameen-playwright`, so installing never prunes another project's browsers from the shared `~/.cache/ms-playwright`. If it is missing: `PLAYWRIGHT_BROWSERS_PATH=~/.cache/alameen-playwright PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright install chromium`. The override is needed on Ubuntu 26.04 and the scripts set it themselves there.

## Evidence

Each run writes screenshots to `alameen/dev/.run/verify/<timestamp>/` (gitignored, never removed by `down.sh`). A failing step adds `FAIL-<step>.png`. Read the screenshot before guessing. Proof standards: drive the real UI path, no internal setters; the person must survive a page reload (server-saved); the final step reloads the page after the delete and checks the row is gone from the server's answer. For a new feature, add steps that exercise it through the UI and check a side effect (for example the row after reload, or a GraphQL read), not just the click. A value saved in the UI shows at once from Twenty's client store and reaches the server a moment later, so a step that saves in the UI and then reloads, runs a job or reads the API first waits for the save with `untilSaved(plural, id or filter, fields, want)` from `api.mjs` (it polls until the record holds `want`, and fails after 30 s naming each field that differs); a fixed `waitForTimeout` or a one-shot read raced the write under load (#136).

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
