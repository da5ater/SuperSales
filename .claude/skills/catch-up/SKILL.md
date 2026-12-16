---
name: catch-up
description: "Mohamed's one way to review what agents built while he was away: every merged change has a card or a one-line skip in one ledger, cards open on the real app grouped by feature, and the reply carries what waits on him. Use for /catch-up, 'catch me up', 'what did we build', 'open the build', 'review the build'; also the last step of every autopilot piece and run, and how a piece writes its card."
---

# Catch-up

Agents build alone. Mohamed is the only reviewer of what they merge, often twenty changes at once, and he reads as product manager, designer and tester together. The card is how he does that. It tells him what the thing is, where it sits, what must exist first, what changed and why, the exact clicks, what he should see, and what else moves. He should never have to ask "what did we actually do here".

This is the only skill for it. The old `ketchup-real`, pstack's `ketchup` for builds, and `ketchup-video` for builds are folded in here.

## The ledger

One log of review state per project, read and written the same way from any laptop, cloud session or agent. Per change: a card or a skip line, seen or not, his verdict (works, broken, note), his notes. A card he closed never comes back as new on any machine: the log only grows, and "seen" cannot be undone.

```
node bin/ledger.mjs status              # cards, new, skips, broken
node bin/ledger.mjs card card.json      # add or replace a card
node bin/ledger.mjs skip 143 "fix, no screen change"
node bin/ledger.mjs seen|verdict|note <slug> ...
```

It is a branch of the Claude config repo (`da5ater/claude-config`), one branch per project, `home/<project>` (alameen: `home/alameen`), cloned to a cache folder. The branch is the project's personal home, not only for catch-up: the ledger is its `catch-up/` folder, and a verifier or script you use on a work project but your colleagues do not want goes in its own folder (`verify/`, `scripts/`). `node ~/claude-config/bin/project-home.mjs path <project>` prints the pulled folder (in a project that carries the baseline and has no `~/claude-config`, use `.claude/baseline/bin/project-home.mjs`: its remote is then the project's own repo, so use it only for a personal project) and `push <project> "msg"` saves it. Nothing is written to the project's own repo. Each writer appends only to its own file, so two machines never edit the same line and there are no conflicts to resolve. `$CATCH_UP_BY` names the writer (default: the machine). Plain node and git, nothing else: Claude Code, Codex and T3 Code run the same commands.

## The project settings file

The settings are found in this order: `--project`, `$CATCH_UP_PROJECT`, a `.catch-up.json` in the project folder or above it, then `projects/<name>/catch-up.json` in this skill, matched by the repo's origin. They hold the repo, base branch, the date to count from, where the ledger lives, rules that skip upkeep, and how to open the app. `projects/alameen/catch-up.json` is the only place alameen is named, so alameen's own repo needs no file. Without any match, nothing runs.

## Open it

The page shows the real running app, not a picture: for a project like alameen the latest `develop` built and seeded on this machine; for a project with a shared staging app (LMS, HRIS) that staging, through a proxy that refuses invites and SMS. The card sits beside it and each step moves the app to the right place. `.catch-up.json` says which: `page.open` (a script that starts the latest build) or `page.url` (a staging address).

1. Run the project's preflight if it has one.
2. `node bin/export-state.mjs`, then the `page.open` script from the settings file, in the background. Wait for `is open`. If it prints `FAIL:`, say that line and stop.
3. Open the page in the browser. Do not click or sign in; the page does.
4. Say how many cards are new. Mohamed drives from there.

## The reply

Voice and length are those of pstack's `ketchup` (read it once for the tone, never run it): plain words, short sentences, what changed for him and not how. In order:

1. One sentence: what waits on him, or that nothing does.
2. The link to the page, how many cards are new, each in a few words. Never describe what a card says.
3. One line for each thing from this chat not yet in the build, and where it stands.
4. One line for work left that you can do yourself.
5. The calls only he can make, in `ketchup`'s shape, with one more: **Decisions to check**. Give the count, and name only the ones that are costly to change: money rules, what outsiders see, data deleted or overwritten.
6. One line for each merged change with no card and no skip. This should be empty. `node bin/check.mjs coverage` lists them.

Without a page for the project, or when `open` fails, say so in one line and give the reply without it. Never switch to pstack's `ketchup` or `ketchup-video`: they ship with the pstack plugin and cannot be removed from here, but this skill replaces them for builds.

## The card

A card is a journey, not a fact sheet. It starts at the beginning of the flow, where a person would start, and walks through the 5 or 6 connected places the feature touches, in the order they depend on each other. Nothing is explained from the middle: each step says where he is, what he does, what he sees, and what that means for the next step. Cards are grouped by feature and ordered by what depends on what, not one per PR in merge order. One card covers every PR of a feature that he would look at together. Every line of a card is run through `pstack:bro` before it is written: the way one person tells another. Fields:

| field | job |
|---|---|
| `what_is` | What this part of the app is, and how it differs from the part that looks most like it. |
| `where` | The menu path, every level named: `[[الناس]] > one person > tab [[العميل]]`. |
| `before` | What must exist before the clicks work, with the sample name to use. |
| `changed` | What is different now and why, in two or three sentences. |
| `steps` | The journey, 2 or more nodes in order: `{label, do, see, path?, user?}`. The exact click, and the exact thing to look for with sample names and numbers. The first step starts at the beginning of the flow. |
| `moves` | What else moves when this changes or is wrong. |
| `decisions` | Calls made without asking, and what it costs to change them. |
| `words` | A plain meaning for every `[[name]]`, saying how it differs from its look-alike. |

Say each fact once. Everything is written the way `pstack:bro` would say it: short words, no internal names (slice, manifest, seed, job, widget). Arabic only inside `[[...]]`, exactly as the app shows it. When the result comes from a background job, the step says the wait and a way to see it now. A step never sends a real email, SMS or invite to anyone but Mohamed.

`node bin/check.mjs lint` fails on missing fields, Arabic outside the brackets, a `[[name]]` with no meaning, and a step that repeats `changed`. Cards imported from the old format are marked `legacy`, skipped by lint, and rewritten when someone touches them.

**Walk it before you show it.** Before the card is written, an agent does every step in the real app, by hand through the UI, exactly as written: create, and also edit what already exists. A step that fails is a bug to fix first, never a card. Record it: `ledger.mjs walk <slug> ok <minutes>`.

## Every piece ends with it

A piece that changes what a person sees writes its card (or adds to its feature's card) and `ledger.mjs card`s it before it asks for his OK. A piece that changes nothing he sees writes one line: `ledger.mjs skip <pr> "<why>"`. Upkeep never gets a card, but it gets that line, so a missing one is never silent.

This is a check, not a request. Autopilot runs `node bin/check.mjs gate --pr <n>` at the end of a piece and `gate --since <run start>` at the end of a run; both exit 1 with one line per PR that has neither a card nor a skip. On Claude Code a Stop hook runs the same gate whenever the repo's git folder holds `catch-up-run` (autopilot runs `check.mjs start-run`, which writes the run's start time there) and blocks the stop up to three times. Codex and T3 Code have no such hook: they run the gate command, and a run is not done until it exits 0.

## Notes become issues

The box under a card, `ledger.mjs note`, keeps what he finds wrong. Paste the notes to pstack's `sharpen`: each becomes an issue in the project's repo.

## Prove it

`node bin/check.mjs coverage` (every merged product PR on a card or skip line), `lint`, and the page's own test `STATE=<dir> VIEWER_PORT=<port> page/click-all.mjs`. A card is proven when a fresh agent given only the card can say what the feature is, where it sits and what comes before it, and do the steps in the running app.

## Why it is shaped like this

- 2026-12-15, B6: he could not tell [[العميل]] from [[الناس]]. So `what_is` names the look-alike.
- 2026-12-15: a card said "we fixed X by adding this property" with no whole picture. So `what_is`, `where` and `before` come first, and the order is fixed.
- 2026-12-15, B8 and B6: three tabs and a three-step journey said the same thing. So each fact once, and the linter checks.
- 2026-12-16: review state lived on one laptop, so the other showed everything as new, and most merged PRs had no card (measured 2026-12-16: 14 of 68 had one). So the ledger, the coverage check and the gate.
