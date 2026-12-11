# Catch-up page

Code here, data in `STATE` (default `~/.claude/orchestrate/alameen/current`). See `../SKILL.md` for the workflow and the record shape.

Scripts, all taking `STATE` and `VIEWER_PORT` (default 3990) from the environment:

- `open.sh`: syncs records from merged PRs, runs the stack alameen-current (ports 3900-3999, worktree `.claude/worktrees/current`, develop's newest commit), serves the page. Reuses the stack when develop has not moved. `LOCK_WAIT=600` waits for another session's heavy job.
- `close.sh [--wipe]`: stops the page and the stack.
- `sync-tabs.mjs [--json file]`: upserts `catch-up` blocks of merged PRs into `STATE/tabs.json` by `pr`; it takes `STATE/tabs.lock` itself, the one lock for `tabs.json`. gh failing keeps the cache.
- `lint-tabs.mjs [file] [--against old.json]`: checks records against the shape.
- `click-all.mjs`: headless proof of the page.
- `server.mjs`: the page and its API (`/tabs.json`, `/open`, `/seen`, `/notes/<key>`, `/evidence/...`).

## Tab paths

- View and page ids change on every wipe, so a path names them: `{view:<view name>}` and `{page:<page layout name>}`, e.g. `/objects/companies?viewId={view:المكاتب}` or `/page/{page:اليوم}`. Record ids come from `alameen/dev/seed.mjs` (`a1a00000-...`).
- `user` is any login in `alameen/dev/accounts.json` (mohamed@, dad@, verify@).
- A tab can carry `"url": "/evidence/<piece>/<file>"` instead of `path`/`user` for a page kept under `STATE/evidence/`.

## Page behaviour

- Opening a tab pushes a history entry (`#<piece>-<n>`); Back and Forward move between tabs and the app frame follows. The frame is navigated with `location.replace` so the app's own loads do not add entries.
- Opened tabs stay in the list, ticked and dimmed. Notes go to `notes/<key>.md`; "Copy all notes" makes one list.
- A click inside the app adds history entries of its own: Back then steps through the app first.
