# alameen-desktop

The Al-Amin desktop shell (Tauri v2, issue #34). It starts the local backend (Postgres, Valkey/Redis, the
Twenty server, worker and front server), shows a splash in Arabic while it comes up, then opens عقارات الأمين
in its own window. Quitting stops everything it started.

This package is standalone: its own `package.json` and `yarn.lock`, not a root workspace, so the root install
and CI cache are untouched (same precedent as `packages/twenty-apps/alameen`).

## Launch by hand (Mohamed)

The built shell with no env uses its own app data dir (`~/.local/share/com.alameen.desktop`) and port base
3700, so it never shares a data dir or ports with the tests (verify: `~/.cache/alameen-desktop-verify`, 3410;
measure-ram: `~/.cache/alameen-desktop-measure`, 3420; the B4 dev dir `~/.cache/alameen-desktop-dev`, 3400).
Your default node is 26, so point the shell at node 24:

```bash
ALAMEEN_DESKTOP_NODE=~/.local/share/mise/installs/node/24.24.0/bin/node \
  /home/mohamed/Personal/alameen/.claude/worktrees/b4-tauri-fc3586/packages/alameen-desktop/src-tauri/target/release/alameen-desktop
```

Sign in as mohamed@alameen.dev (password in `alameen/dev/accounts.json`). Close the window to stop
everything; logs are in `~/.local/share/com.alameen.desktop/logs/` (`shell.log` first).

## Run

Needs node ^24.5 (PATH or `ALAMEEN_DESKTOP_NODE`), `postgres`/`pg_ctl`/`initdb`/`pg_isready`/`psql`,
`redis-server` (Valkey) and `redis-cli` or `valkey-cli` on PATH, and built Twenty (`npx nx build twenty-server`, `npx nx build twenty-front`).
The shell never builds; a missing build shows on the splash.

```bash
cd packages/alameen-desktop
yarn install                     # @tauri-apps/cli only
export TMPDIR=~/.cache/alameen-tmp CARGO_TARGET_DIR=$PWD/src-tauri/target

# dev (this laptop's port block and a throwaway data dir)
ALAMEEN_DESKTOP_PORT_BASE=3400 ALAMEEN_DESKTOP_DATA_DIR=~/.cache/alameen-desktop-dev \
  flock ~/.cache/alameen-tmp/heavy.lock npx tauri build --no-bundle
ALAMEEN_DESKTOP_PORT_BASE=3400 ALAMEEN_DESKTOP_DATA_DIR=~/.cache/alameen-desktop-dev \
  src-tauri/target/release/alameen-desktop

# the same stack with no window (prints the front URL; Ctrl+C stops it; SIGUSR1 retries a failed stack)
src-tauri/target/release/alameen-desktop --backend-only
```

The first launch on an empty data dir runs `initdb`, the schema, instance commands and the two dev
workspaces from `alameen/dev/accounts.json` (owner mohamed@alameen.dev, locale ar-SA), schedules Twenty's
cron trigger, then makes the workspace ours the way `up.sh` does: `alameen/dev/app.sh` (builds and installs
the alameen app; make-it-ours trashes Twenty's sample records and sets our menu and labels) and
`alameen/dev/seed.mjs` (onboarding, Dad and the verify login, the Arabic sample), both with
`ALAMEEN_BACKEND=native`. Later launches run instance commands only when `dist/main.js` changed, and
app.sh and seed.mjs only when the app's version (its `package.json`) changed (`state.json` keys `app`,
`seed`). The app needs its own dependencies once: `cd packages/twenty-apps/alameen && yarn install`.
The dev workspace shape (exactly the two workspaces, ours the newest) is checked once, when the first run
makes it; later launches accept any workspaces.

The database `default` is dropped only while it holds no workspace (a first run killed before its
workspaces existed). If `state.json` is lost but the database has the first run's two workspaces, the shell
keeps the database and rebuilds `state.json` (instance commands, app.sh and seed.mjs run once more, all
idempotent); with any other workspaces it stops on the splash and drops nothing. Every `psql` call the
shell makes gives up after 60 s (`PGCONNECT_TIMEOUT` 10 s) or when the shell quits, so a stalled Postgres
cannot hang a start or a quit.

A data dir made before the shell ran app.sh keeps Twenty's sample records: make-it-ours only trashes them
in a workspace's first hour. Delete such a data dir to start over.

### The group watcher, once a day

The shell runs the Facebook group watcher ([`jobs/`](jobs/README.md), a read-only headless browser job)
through `alameen/dev/group-watcher.sh`, which mints the workspace's API key and points it at the stack's
server. It runs once every 24 hours while the stack is Ready, the first time 5 minutes after Ready, and is
stopped after 2 hours or when the shell quits (before the stack stops). When it last started and how it ended
are in `<data>/jobs.json`, so a relaunch neither repeats the day's run nor skips it; its output is in
`logs/group-watcher.log` and its run shows on شغال دلوقتي like any other.

It waits for a Facebook login: until `<data>/group-watcher/profile` exists the shell logs one line and runs
nothing. Sign in once (a Chromium window opens; close it when you are signed in):

```bash
alameen/dev/group-watcher.sh --login
```

That uses the default data dir (it follows `XDG_DATA_HOME` the way the shell does); for another one set
`ALAMEEN_WATCHER_DIR=<data>/group-watcher`. If Chromium outlives the watcher (Playwright starts it in a session of
its own), the shell kills whatever still carries the job's marker `ALAMEEN_DESKTOP_JOB=group-watcher:<instance>`.

To run it now, launch the shell a second time with the flag; the running shell starts it (once the stack is
Ready) and the second launch exits:

```bash
src-tauri/target/release/alameen-desktop --run-group-watcher
```

The shell passes its own `WATCHER_*` settings and `FACEBOOK_ORIGIN` on to the watcher (see [`jobs/`](jobs/README.md)).
`group_watcher = false` in `desktop.toml` (or `ALAMEEN_DESKTOP_GROUP_WATCHER=0`) turns the daily run off;
`--run-group-watcher` still works.

## Config

Defaults, then `<data>/desktop.toml`, then env:

| setting | default | toml key | env |
|---|---|---|---|
| data dir | `~/.local/share/com.alameen.desktop` (`%LOCALAPPDATA%\com.alameen.desktop`) | – | `ALAMEEN_DESKTOP_DATA_DIR` |
| port base | 3700 (server +0, front +1, postgres +32, valkey +79) | `port_base` | `ALAMEEN_DESKTOP_PORT_BASE` |
| repo checkout | this repo | `repo` | `ALAMEEN_REPO` |
| server / worker heap | 1024 / 768 MB | `server_heap_mb`, `worker_heap_mb` | `ALAMEEN_DESKTOP_SERVER_HEAP_MB`, `..._WORKER_HEAP_MB` |
| postgres shared_buffers, valkey maxmemory | 128 / 128 MB | `pg_shared_buffers_mb`, `redis_maxmemory_mb` | – |
| node binary | `node` on PATH | – | `ALAMEEN_DESKTOP_NODE` |
| group watcher once a day | on | `group_watcher` | `ALAMEEN_DESKTOP_GROUP_WATCHER` (0 or 1) |

Ports are fixed per data dir and never shifted: the front origin is the webview's storage key, so a moved
port would sign the user out. A taken port fails on the splash with the port and its owner. The check
covers 127.0.0.1 and [::1]: the webview opens `http://localhost:<front>/`, which WebKit may resolve to ::1
first. (The front stays on `localhost`: `alameen/dev`'s scripts and up.sh sign in with that origin.)

The data dir holds `desktop.lock` (one shell per data dir), `instance-id` (the marker every sidecar carries
as `ALAMEEN_DESKTOP_INSTANCE`), `secrets.json` (0600, made once), `state.json`, `stack.json` (phase and live
sidecars), `jobs.json` (the daily jobs' last start and exit), `group-watcher/` (the watcher's Facebook
profile, `seen.json`, screenshots), `pg/`, `redis/`, `run/.env` (Twenty's env, rewritten every launch; every node sidecar runs with
cwd `run/` so Twenty's `.env` loader reads this file, not the repo's), `run/alameen.env` (ports and secrets
for alameen/dev's scripts, 0600), `app/` (those scripts' own state and logs), `storage/`, `tmp/`, `logs/`,
`webview/`.

## Checks

```bash
cd src-tauri && flock ~/.cache/alameen-tmp/heavy.lock cargo test   # supervisor, leftovers, provisioning, config
flock ~/.cache/alameen-tmp/heavy.lock node scripts/verify.mjs      # invariants 1-5, 8-10, 13, 14, ours, state, W
# RAM, shell vs Chromium (needs the probe build and Playwright's Chromium in PLAYWRIGHT_BROWSERS_PATH)
CARGO_TARGET_DIR=$PWD/src-tauri/target/probe npx tauri build --no-bundle --features probe
node scripts/measure-ram.mjs     # takes the heavy lock per run itself; results in ~/.claude/orchestrate/alameen/handoffs/b4/
```

verify fails as soon as the stack reports Failed or the shell it waits on exits, and stops every shell it
launched before it exits. measure-ram runs 3 runs per arm, each alone under the shared heavy lock, waits for
6 GB available before each, and records per run its start, end and the other threads' heavy processes
(`ram-runs.jsonl`, summarized into `ram.json` and `ram.md`).

verify's `1` also keeps a `sleep` and a `bash` with their cwd in `<data>/logs` (a user's terminal and pager)
alive through every launch, retry and quit. `9` compares `git status` and lists every file written into the
checkout during the run, ignored ones included (`find -newer`); the only writes allowed are app.sh's
(`packages/twenty-apps/alameen/{node_modules,.yarn,.twenty}`: its `yarn install --immutable` on a checkout
without the app's dependencies, and the app build's tarball) and verify's own check 8 on
`packages/twenty-server/.env`. `state` deletes `state.json` from a provisioned data dir and wants the same
workspaces and people back with `state.json` rebuilt. `ours` runs `app.sh --check` against the stack and
counts Twenty's sample people (want 0) and ours; `W` needs a Hyprland session and the probe build: it makes a headless output, sends its windows
there by window rule, and compares the page's `innerWidth`/`innerHeight` with the window's size, tiled alone,
tiled beside another window, and floating at 1500x900 and 820x620 (the rules stay until Hyprland reloads;
they only match verify's own window classes).

## Differences from the design (B4 design, opus runner)

- **Invariant 7.** Tauri 2.13 injects a non-configurable `window.__TAURI_INTERNALS__` into every page, the
  Twenty page included, so "undefined on the front origin" cannot hold. The boundary is the ACL: the only
  capability (`capabilities/splash.json`) has no `remote` entry, so an `invoke` from the front origin is
  refused. `scripts/scenario.js` tries one and records the refusal.
- **Loopback preload.** Twenty's `main.ts` calls `app.listen(NODE_PORT)` with no host, which binds every
  interface. The server and worker run with `node --require sidecar/loopback.cjs`, which pins a host-less
  `listen()` to 127.0.0.1 (invariant 10). No upstream file changes.
- **Probe feature.** This machine's webkit2gtk-4.1 ships no WebKitWebDriver, so `tauri-driver` cannot run.
  `--features probe` (never in the shipped build) evaluates the script named by `ALAMEEN_DESKTOP_PROBE` in
  each front page and appends what it reports through `document.title` to `<data>/logs/probe.jsonl`.
  measure-ram's shell arm uses it.
- **Single instance per data dir.** `tauri-plugin-single-instance` keys on the app identifier, which would
  also block a dev shell on another data dir. The shell holds an OS lock on `<data>/desktop.lock` and a
  second launch asks the first to show its window over `<data>/desktop.sock`, then exits.
- **Splash polls.** The splash polls the `stack_state` command twice a second instead of listening to a
  `stack` event: no race with events sent before the page loaded, and no event permissions.
- **Leftover identity.** A leftover is a process of our uid that carries the exact instance marker, or that
  runs one of the sidecar binaries (the resolved postgres, redis-server and node, compared by
  `/proc/<pid>/exe`), has its cwd inside the data dir and is not this shell's descendant. The marker alone
  misses programs that rewrite their environ for a process title (postgres backends; Valkey did too and now
  runs with `--set-proc-title no`). The binary test keeps the user's own shell, pager or `psql` in
  `<data>/logs` out of it. A leftover Postgres is stopped with `pg_ctl` only when `postmaster.pid` names a
  live process of our uid whose exe is our postgres and whose cwd is our `pg/`; otherwise the pid file is
  stale (after a crash or reboot its pid may belong to anything), the shell removes it and signals nothing.
- **`<data>/run/dist`.** Twenty's TypeORM entity globs are relative to the cwd (`dist/engine/...`), so the
  shell links `<data>/run/dist` to the server's dist. Windows needs a junction (gap).
- **WebKit on Wayland.** On this NVIDIA + Hyprland laptop the DMA-BUF renderer kills the shell with
  "Error 71 (Protocol error) dispatching to Wayland display"; the shell sets
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Linux unless it is already set.
- **stack.json.** The design's `sidecars.json` is `stack.json` and also carries the stack phase, which
  verify reads to follow a headless stack.
- **AppInstall and Seed in this PR** (the design put them in PR 2). Mohamed's bar is "opens our
  workspace". The seam is the design's: `alameen/dev/lib.sh` gains `ALAMEEN_BACKEND=native`, under which
  `dev_sql`/`dev_redis` talk to the shell's Postgres and Valkey with native `psql`/`redis-cli` and the
  ports, secrets, state dir and server cwd come from `ALAMEEN_ENV_FILE`; without it they run exactly the
  docker commands as before. app.sh, workspace-key.sh, api-key.mjs and seed.mjs use it.
- **Minimum window size 800x600**, not 1024x700. Hyprland tiles a window to half of a 1920 screen (941 px)
  whatever its minimum, and GTK then lays the page out at the minimum width and clips its right side,
  which in Arabic is the sidebar.

## Windows gaps (unproven; the slice is Linux only)

- `platform/windows.rs` is a stub: process identity (creation time + image path), signals and port owner
  lookup return nothing. Needed: a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` for every sidecar,
  `CTRL_BREAK`/`TerminateProcess` for `TermGroup`, and leftover detection from the stored identities
  (reading another process's environment is not practical there).
- `Runtime::Bundled`: portable Postgres, Valkey or Memurai, and `node.exe` under `resources/bin`, plus a
  staged server tree (`yarn workspaces focus --production`) with the front build in `dist/front`, which
  also drops the separate front process.
- `pg_ctl stop` works on Windows, but initdb under a profile path with Arabic letters or spaces is known
  trouble; keep the data dir at `%LOCALAPPDATA%\com.alameen.desktop`.
- The single-instance socket is Unix only; Windows needs a named pipe.
- WebView2: bootstrapper in the installer, its own user-data folder for `data_directory`.
- `app.sh` (bash) needs a node port or Git Bash; `seed.mjs` and `api-key.mjs` are node already.
- Installer (NSIS/MSI), signing, auto-update.

## Follow-ups

1. Staged one-origin server tree (drops the front process).
2. Windows bundle (the gap list above).
3. Product provisioning without dev accounts before any office install.
4. Installer and signing, auto-update, tray, external links to the system browser, heap tuning from the
   measured numbers.
