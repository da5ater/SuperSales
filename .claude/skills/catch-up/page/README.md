# Catch-up page

Code here. Data is the ledger (`../bin/ledger.mjs`); `../bin/export-state.mjs` writes it into `STATE` (`tabs.json`, `seen.json`, `glossary.json`, `keymap.json`) for the page, and the page writes seen and notes back to the ledger when `CATCH_UP_PROJECT` is set. See `../SKILL.md`.

- `server.mjs`: the page and its API (`/tabs.json`, `/seen/<key>`, `/notes/<key>`, `/open`, `/evidence/...`). The project's open script starts it.
- `forms/`: three prototype card forms on sample data (`LEDGER=<dir> PORT=3200 node forms/server.mjs`). The page records minutes per card.
- `click-all.mjs`: headless proof of the page.
- `server-hris.mjs`, `server-dopay.mjs`: page variants for projects that use a shared staging app. Their settings go in that project's `.catch-up.json`.
- The project's stack scripts live in `../projects/<name>/` (`open.sh`, `close.sh`, `catch-up.json`). Nothing in `bin/` or here names a project.

Tab paths: `{view:<view name>}` and `{page:<page layout name>}` stand for ids that change on every wipe. `user` is a login the project's accounts file knows. A step can carry `url: "/evidence/<file>"` instead of `path`/`user`.
