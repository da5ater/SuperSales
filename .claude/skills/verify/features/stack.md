# Local stack

One command brings Twenty up with a seeded workspace; a second run is harmless; data survives `down.sh`.

## Sub-features

- `up` idempotent start (`alameen/dev/up.sh`).
- `down` stop and keep data; `--wipe` deletes the volume.
- `status` processes and measured memory (`alameen/dev/status.sh`, `--json`).

## How to get to it (user POV)

Run the three scripts from a terminal in `alameen/dev/`. Ports come from `alameen/dev/.env`.

## Driving it with shell

- **Persistence.** Run `verify.mjs` (creates and deletes a person), then create a person by hand in the UI, run `down.sh`, `up.sh`, and see the person still listed.
- **Idempotence.** `up.sh` twice: the second prints "already running" and takes seconds.
- **Port block.** Copy `alameen/dev/.env.example` to `.env` with `SERVER_PORT=3400 FRONT_PORT=3401 PG_PORT=3432 REDIS_PORT=3479 COMPOSE_PROJECT_NAME=alameen-b3` for a second worktree.

## Gotchas

- After `down.sh --wipe` the next `up.sh` keeps the builds and re-seeds the database (about 90 seconds).
- Only one stack fits in memory comfortably.
