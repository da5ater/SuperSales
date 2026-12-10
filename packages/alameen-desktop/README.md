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

Needs node ^24.5 (PATH or `ALAMEEN_DESKTOP_NODE`), `postgres`/`pg_ctl`/`initdb`/`pg_isready`/`psql` and
`redis-server` (Valkey) on PATH, and built Twenty (`npx nx build twenty-server`, `npx nx build twenty-front`).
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
workspaces from `alameen/dev/accounts.json` (owner mohamed@alameen.dev, locale ar-SA). Later launches only
run instance commands when `dist/main.js` changed, then schedule Twenty's cron trigger if missing.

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

Ports are fixed per data dir and never shifted: the front origin is the webview's storage key, so a moved
port would sign the user out. A taken port fails on the splash with the port and its owner.

The data dir holds `desktop.lock` (one shell per data dir), `instance-id` (the marker every sidecar carries
as `ALAMEEN_DESKTOP_INSTANCE`), `secrets.json` (0600, made once), `state.json`, `stack.json` (phase and live
sidecars), `pg/`, `redis/`, `run/.env` (Twenty's env, rewritten every launch; every node sidecar runs with
cwd `run/` so Twenty's `.env` loader reads this file, not the repo's), `storage/`, `tmp/`, `logs/`, `webview/`.

## Checks

```bash
cd src-tauri && cargo test                                       # supervisor, restart policy, leftovers, config
flock ~/.cache/alameen-tmp/heavy.lock node scripts/verify.mjs    # invariants 1-5, 8-10, 13, 14 on the built binary
# RAM, shell vs Chromium (needs the probe build and Playwright's Chromium in PLAYWRIGHT_BROWSERS_PATH)
CARGO_TARGET_DIR=$PWD/src-tauri/target/probe npx tauri build --no-bundle --features probe
flock ~/.cache/alameen-tmp/heavy.lock node scripts/measure-ram.mjs
```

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
  is not this shell's descendant and has its cwd inside the data dir. The marker alone missed Valkey: its
  proc-title rewrite clobbers `/proc/<pid>/environ` (Valkey also runs with `--set-proc-title no` now).
- **`<data>/run/dist`.** Twenty's TypeORM entity globs are relative to the cwd (`dist/engine/...`), so the
  shell links `<data>/run/dist` to the server's dist. Windows needs a junction (gap).
- **WebKit on Wayland.** On this NVIDIA + Hyprland laptop the DMA-BUF renderer kills the shell with
  "Error 71 (Protocol error) dispatching to Wayland display"; the shell sets
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Linux unless it is already set.
- **stack.json.** The design's `sidecars.json` is `stack.json` and also carries the stack phase, which
  verify reads to follow a headless stack.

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
- `app.sh` and `seed.mjs` (bash, docker compose exec) need node ports.
- Installer (NSIS/MSI), signing, auto-update.

## Follow-ups

1. PR 2: `app.sh` + `seed.mjs` seam for the native backend (`ALAMEEN_BACKEND=native`), `AppInstall` and
   `Seed` steps; rerun measure-ram with the Property object installed.
2. Staged one-origin server tree (drops the front process).
3. Windows bundle (the gap list above).
4. Product provisioning without dev accounts before any office install.
5. Installer and signing, auto-update, tray, external links to the system browser, heap tuning from the
   measured numbers.
