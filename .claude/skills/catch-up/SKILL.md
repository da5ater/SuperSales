---
name: catch-up
description: Opens the latest alameen build as one guided tab per change, so Mohamed sees what agents built while he was away and what to critique. Use when the user types /catch-up or says "catch me up on the build", "open current build", "latest build", or "review the build". Also says how a piece writes its catch-up record in its PR body and how the page's notes become issues.
---

# Catch-up

Agents build alameen alone. When Mohamed is free he runs `/catch-up`: the latest build opens with one tab per change, each saying what changed, what to do, what he should see and why it matters. Page code is `page/` in this skill's folder; data is the state folder `STATE` (default `~/.claude/orchestrate/alameen/current`: `tabs.json`, `seen.json`, `notes/`, `run/`, `evidence/`, `shots/`).

## Open it

1. Run `~/.claude/skills/autopilot/preflight.sh`. If it fails, wait; never start anyway.
2. Run `page/open.sh` in the background and wait on its log for the line `is open` (about 5 minutes when develop moved, under a minute when not). If it prints `FAIL:`, report that line and do not open the page. It syncs the records from merged PRs first, so a gh failure only means the cached `tabs.json` is used.
3. Open `http://localhost:3990/` in the browser pane. Do not click or sign in there; the page signs in by itself.
4. Say how many changes are new (the page counts unopened ones; `seen.json` holds the opened ones). Then stop: Mohamed drives.

Stop it with `page/close.sh` (`--wipe` also deletes the database). It stops itself after 60 minutes with no page activity.

## Use it

- Click a change, or press the arrow keys or the arrow buttons. Back and Forward move between tabs and the app follows.
- Opened tabs stay in the list, ticked and dimmed.
- The box under the card is for notes on what is wrong; they save to `notes/<piece>-<n>.md`.
- `Copy all notes` makes one list. Paste it to the `sharpen` camp: each note becomes an issue in da5ater/alameen (see memory: ideas become issues there).

## Write the record (every piece)

A piece puts one fenced block in its PR body, written after the PR is ready and before it merges:

````
```catch-up
{ "piece": "B11", "pr": 129, "issue": 50, "title": "Reports slice 1: [[الفلوس]] and [[القمع]] report pages",
  "merged_at": "2026-12-11T00:10:00Z",
  "decisions": ["One plain line per call you made without asking."],
  "tabs": [ { "label": "Money report",
    "changed": "New [[الفلوس]] page: what buyers and sellers still owe you.",
    "do": "Open [[الفلوس]] from the menu.",
    "see": "Eight totals at the top: 58k still owed, 100k in deposits.",
    "why": "You can see what is owed without opening every deal.",
    "path": "/page/{page:الفلوس}", "user": "mohamed@alameen.dev", "seed": "three seeded deals" } ] }
```
````

- One tab per thing Mohamed can open and see. `changed`, `do`, `see`, `why` are required, plain English in the `/bro` way: short words, no internal names (widget, slice, manifest, seed, job).
- Arabic only inside `[[...]]`, the exact name as it shows in the app. Any Arabic outside is an error. No `look_for`.
- `path` and `user` follow `page/README.md` (`{view:name}` and `{page:name}` for ids that change, seeded records only). A piece with no screen uses `"url": "/evidence/<piece>/<file>"` instead of `path` and `user`.
- Keys are `<piece>-<n>` (n = tab index, 1-based). Later PRs of the same piece add tabs after the old ones; never reorder or drop.
- Check the record before merging: put it in a file, wrap it as `[ {…} ]`, run `node page/lint-tabs.mjs <file> --against $STATE/tabs.json` (`pr` and `merged_at` may be left out; sync fills them). Exit 1 prints one line per problem.
- After the merge, the next `open.sh` (`page/sync-tabs.mjs`) reads merged PRs into develop whose body has the block and upserts by `pr` into `tabs.json`.

## Prove the page

`STATE=<dir> VIEWER_PORT=<port> ~/.claude/skills/autopilot/heavy.sh node page/click-all.mjs` runs it headless: every tab opened, the card's four parts, chips, Back through all, ticks, notes. It restores `seen.json` and `notes/`. Test beside a live page on another port and a copy of the state folder.
