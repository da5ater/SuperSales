---
name: catch-up
description: Opens the latest alameen build as one guided tab per change, so Mohamed sees what agents built while he was away and what to critique. Use when the user types /catch-up or says "catch me up on the build", "open current build", "latest build", or "review the build". Also says how a piece writes its catch-up record in its PR body and how the page's notes become issues.
---

# Catch-up

Agents build alameen alone. When Mohamed is free he runs `/ketchup-real` (the page plus the calls waiting on him, in pstack's ketchup shape) or `/catch-up` (the page alone): the latest build opens with one tab per change, each saying what changed, what to do, what he should see and why it matters. Page code is `page/` in this skill's folder; data is the state folder `STATE` (default `~/.claude/orchestrate/alameen/current`: `tabs.json`, `seen.json`, `notes/`, `run/`, `evidence/`, `shots/`).

## Open it

1. Run `~/.claude/skills/autopilot/preflight.sh`. If it fails, wait; never start anyway.
2. Run `page/open.sh` in the background and wait on its log for the line `is open` (about 5 minutes when develop moved, under a minute when not). If it prints `FAIL:`, report that line and do not open the page. It syncs the records from merged PRs first, so a gh failure only means the cached `tabs.json` is used.
3. Open `http://localhost:3990/` in the browser pane. Do not click or sign in there; the page signs in by itself.
4. Say how many changes are new (the page counts unopened ones; `seen.json` holds the opened ones). Then stop: Mohamed drives.

For HRIS (dopay People, shared staging, no local stack): `node page/server-hris.mjs` serves the page on 3992 and staging through a proxy on 3993 that refuses invite and SMS calls; records in `~/.claude/orchestrate/hris/current`. You sign in inside the frame yourself; nothing signs in automatically.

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
    "fits": "It adds up the deals' deposits and balances, so a deal you fix shows here the next time you open it.",
    "path": "/page/{page:الفلوس}", "user": "mohamed@alameen.dev", "seed": "three seeded deals" } ] }
```
````

- **Journey (the end-to-end walk).** QA calls this an end-to-end scenario, a user journey, or an acceptance walkthrough (the automated version is an end-to-end test). A tab shows one change; the journey follows one real thing through the app from where it starts to where it ends, so he sees the change in context. The record gets `"journey": [ { "label", "do", "see", "means", "path"?, "user"?, "url"? } ]`, 2 to 5 steps, shown on the card as "Follow it through": one button per step that moves the app there, and under it, in the `/pstack:bro` voice, what to do, what you see, and what it means for the next step (what the app did behind the scenes). Take one story, such as a buyer who must sell first: mark the buyer, pick the seller she waits on, open the seller and see her waiting, then see what her money does to the matches. A step with no screen (a message arrives, a reminder is due) gives a `url` to evidence or just the text. A piece that really has one screen and no story writes `"journey_skip": "one plain reason"` instead. The linter requires one or the other on new records.
- **Where this lives (`where`, required on new records).** Mohamed reads the card as the product manager, not the builder, and he is learning the app from it. Give the path to the place from the app's menu, every level named, e.g. `"[[الناس]] > one person > tab [[العميل]] > box [[نسخة الفانل]]"`. If the place sits inside another place, say what each outer place is for. A card that leaves him asking "what is this and where am I" failed even if every field is right (B6-call-fields, 2026-12-15: he could not tell [[العميل]] from [[الناس]]).
- **Every app word gets a meaning.** Each `[[name]]` on a new record needs a one-line plain meaning in `$STATE/glossary.json` (`{ "name": "what it is and how it differs from the nearest look-alike" }`); the card lists them under "Words on this card" and the linter refuses a chip with no meaning. Two words that sound alike get meanings that say the difference.
- **Say each fact once.** The journey and the tabs must not repeat each other (B8-73 and B6-64, 2026-12-15: three tabs and a three-step journey with the same words; he asked if he was going crazy). When the change is one story, write the story as the journey and keep only tabs for places the journey does not pass through. The linter flags a step whose `do` or `see` matches a tab's.
- **Walk it before you show it.** Before the record merges, an agent does every `do` and every journey step in the real app, by hand through the UI, exactly as written: create, and also edit a record that already exists, and paste as well as type. A step that fails is a bug to fix first, never a tab (B6-64: editing an existing phone failed and copy said it did not copy; Mohamed found it, the agent should have).
- **Waits.** When the result comes from a background job ("within 5 minutes", "every night"), the `do` says the wait and gives a way to see the result now (a run-now step or an evidence page). Otherwise he checks too early, sees nothing, and reads it as broken.
- **Name the simpler way.** When the piece chose a background job, a worker or a cleanup over a simpler rule (a validation that stops the problem, a field computed from another), one `decisions` line says the simpler way and why it was not taken. "Why not just block it?" should never be his first question (B6-64).
- **No side effects on people.** Walking a journey never sends a real email, SMS, invite or notification to anyone but Mohamed, or to a sink service that delivers nowhere. A project's own staging rules (no "Send invite", which test companies only, put back what you change) go on every card that comes near them, in the step's `do`.
- One tab per thing Mohamed can open and see. `changed`, `do`, `see`, `why`, `fits` are required, and each one, plus every line of `decisions`, is written through `/pstack:bro`: the way one person tells another, short words, no internal names (widget, slice, manifest, seed, job). Each section has one job:
  - `changed` (What changed): what is different for him now, in one sentence.
  - `where` sits on the record, not the tab: see "Where this lives" above.
  - `do` (What to do): the exact click or place to go, in order.
  - `see` (What you should see): the exact thing to look at and where it sits on the screen, with the sample names and numbers, so he knows what "working" looks like.
  - `why` (Why it matters): what he can do now that he could not before.
  - `fits` (How it connects): the load-bearing part. Which other part of the app feeds this, which reads it, and what else moves when it changes or is wrong. One or two plain sentences. Shown only when present; the linter requires it on new records.
  - `decisions` (Decisions made without you): the call in plain words and what it would cost to change later, so keep or change is a quick answer.
  - Before the PR merges, read every section once as `/pstack:bro` would: any sentence a non-engineer would not say out loud gets rewritten.
- Arabic only inside `[[...]]`, the exact name as it shows in the app. Any Arabic outside is an error. No `look_for`.
- `path` and `user` follow `page/README.md` (`{view:name}` and `{page:name}` for ids that change, seeded records only). A piece with no screen uses `"url": "/evidence/<piece>/<file>"` instead of `path` and `user`.
- Keys are `<piece>-<n>` (n = tab index, 1-based). Later PRs of the same piece add tabs after the old ones; never reorder or drop.
- Check the record before merging: put it in a file, wrap it as `[ {…} ]`, run `node page/lint-tabs.mjs <file> --against $STATE/tabs.json` (`pr` and `merged_at` may be left out; sync fills them). Exit 1 prints one line per problem.
- After the merge, the next `open.sh` (`page/sync-tabs.mjs`) reads merged PRs into develop whose body has the block and upserts by `pr` into `tabs.json`.

## Prove the page

`STATE=<dir> VIEWER_PORT=<port> ~/.claude/skills/autopilot/heavy.sh node page/click-all.mjs` runs it headless: every tab opened, the card's four parts, chips, Back through all, ticks, notes. It restores `seen.json` and `notes/`. Test beside a live page on another port and a copy of the state folder.
