# Local stack

One command brings Twenty up with a seeded workspace; a second run is harmless; data survives `down.sh`.

## Sub-features

- `up` idempotent start (`alameen/dev/up.sh`).
- `down` stop and keep data; `--wipe` deletes the volume.
- `status` processes and measured memory (`alameen/dev/status.sh`, `--json`).
- `backup` pg_dump plus local file storage into `alameen/dev/.run/backups/<timestamp>/`; `--test-restore` proves the dump restores (`alameen/dev/backup.sh`).
- `baseline` the numbers below, remeasured with `alameen/dev/baseline.sh` (about 4 minutes, restarts the stack).

## How to get to it (user POV)

Run the three scripts from a terminal in `alameen/dev/`. Ports come from `alameen/dev/.env`.

## Driving it with shell

- **Persistence.** Run `verify.mjs` (creates and deletes a person), then create a person by hand in the UI, run `down.sh`, `up.sh`, and see the person still listed.
- **Idempotence.** `up.sh` twice: the second prints "already running" and takes seconds.
- **Port block.** Copy `alameen/dev/.env.example` to `.env` with `SERVER_PORT=3400 FRONT_PORT=3401 PG_PORT=3432 REDIS_PORT=3479 COMPOSE_PROJECT_NAME=alameen-b3` for a second worktree.

## Baseline (after the config trims, caps and Postgres/Redis limits)

Measured 2026-12-06 on the 7 GB WSL2 dev machine with `alameen/dev/baseline.sh`. Later PRs compare against these; rerun the script and say so when they move.

| Number | Value | Method |
| --- | --- | --- |
| Cold start | 28.7 s | `down.sh` (data kept, both builds current), then wall time of `up.sh` until it prints "is up" (compose, migrations check, server and front answering, worker alive). |
| Idle RAM, whole stack | 1569 MiB | 60 s after start with nothing driving it, `status.sh --json`: RSS of each host process tree (server 773, worker 688, front 61) plus `docker stats` (postgres 42, redis 5). |
| People list load, p95 | 3094 ms (median 1978, min 1137, max 3371) | 25 loads, headless Chromium. Each load is a new page in a signed-in context (browser HTTP cache warm, app state cold). Timed from `goto` commit until the 20th table row (`row-id-*`) is rendered. Nearest-rank p95 of 25 = the 24th value. |
| Person record load, p95 | 2636 ms (median 2223, min 2019, max 2636) | Same method for the seeded person "Mark Young" (fake data). Timed until the Emails value and the Job Title value are both visible. |

Config behind them: Gmail, Microsoft and Google mail/calendar sync, IMAP/SMTP/CalDAV, billing and multi-workspace all `false` in the server env `up.sh` writes (the dev seed and verify pass with multi-workspace off, checked on a fresh wiped database). Postgres 16 with `pg_stat_statements` preloaded and `shared_buffers=128MB`; Redis `maxmemory 128mb`, `noeviction`. Node heap caps `--max-old-space-size` 1024 (server) and 768 (worker), set in `alameen/dev/.env` (`SERVER_HEAP_MB`, `WORKER_HEAP_MB`): measured RSS is 773 and 688 MiB and the heap is only part of RSS, so the caps leave headroom while stopping a leak from taking the 7 GB machine.

## Backup and restore

`alameen/dev/backup.sh` writes `db.dump` (custom format) and `storage.tgz` (Twenty's local storage folder, `STORAGE_LOCAL_PATH`, default `packages/twenty-server/.local-storage`; skipped when `STORAGE_TYPE` is not `local`). `--test-restore` restores the dump into a scratch database `alameen_restore_<timestamp>` on the same Postgres, compares the Apple workspace person count with the live one, checks the workspace row, and drops the scratch database. The live database is only read.

## Gotchas

- After `down.sh --wipe` the next `up.sh` keeps the builds and re-seeds the database (about 90 seconds). Editing `packages/` makes the next `up.sh` rebuild and restart what changed (server edit: server and worker; front edit: front); editing the env or compose config restarts what reads it.
- Only one stack fits in memory comfortably.
