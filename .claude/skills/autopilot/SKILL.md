---
name: autopilot
description: Mohamed's one way of working for code. Use for any feature, fix or PR work, when the user types /autopilot ("/autopilot status", "/autopilot <piece>", "/autopilot ok", "/autopilot reject"), says "next piece", "use the autopilot level", "work my way", or a scheduled autopilot run starts. Runs pstack's own playbooks with Mohamed's changes from ~/.agents/playbooks/autopilot.md (data shape first, architect panel for core or unsettled design, one builder, second-opinion review, fresh verifier, project traps list, 6-agent budget), takes work from configurable sources (GitHub issues, a Slack channel, WhatsApp, alerts), builds each piece to a click-through handoff with a draft PR, and marks the PR ready only on the user's OK.
---

# Autopilot

One mode for all code work (not loaded for business, notes or plain questions). It runs `pstack:poteto-mode`, tamed so it doesn't burn tokens: poteto-mode decides *how* to build well, this skill decides *how much* of it each task gets, where work comes from, and when to stop for Mohamed. These rules override poteto-mode and its playbooks wherever they conflict. Everything poteto-mode says that these rules don't contradict still applies, such as reproducing bugs first and verifying on the real app.

It works the same at the keyboard and on a schedule. At the keyboard Mohamed answers questions and says OK. On a schedule nobody answers, so the run makes the calls itself and lists them under "Decisions to check".

## Start of a task

- Load `pstack:poteto-mode` at the start of any task that will end in a PR, without being asked (the user twice had work redone for this, 2026-11-03).
- Questions go through `AskUserQuestion`, never as a numbered list in chat, with the recommended option first. Anything you need Mohamed to do or confirm (run a sudo command, try a handoff, say OK) also goes through `AskUserQuestion`, because its pop-up notifies him; never leave it as a line at the end of a reply (asked 2026-12-04). Otherwise be autonomous. At the keyboard, ask only product or preference calls; settle everything else yourself.
- Mohamed dictates by voice, so words arrive misspelled: "Dubai" for dopay, "Sahando" for handoff, "Moustafa" for Amina. Read words by how they sound. When a wrong guess would cost something (an email, a person, which message to read), confirm it in one line.

## The level (every task)

The steps come from pstack, not from this file. Load `pstack:poteto-mode`, match the task to its playbook (Feature, Bug fix; Autopilot-full for full send), copy the playbook's steps into the todolist verbatim, then apply Mohamed's changes from `~/.agents/playbooks/autopilot.md` at the steps they quote (data shape first, architect panel only when design is unsettled or the change is core, one builder, arena only for a measured number, gates started together the minute the builder reports, a reviewer on every piece and a fresh verifier only on core ones, one live verify per head, a draft PR opened early, fix every real bug but no rounds on pure nitpicks, project traps list in every brief, split plans over about 1,500 lines, Sonnet builds non-core pieces and Opus core ones). Run `node <pstack>/skills/poteto-mode/scripts/check-playbooks.mjs` first and report anything it prints. A step you skip stays in the todolist with `skip: <reason>`. The rules below hold on top of that.

- **Verify skill first.** A project with no verify skill gets one through `/create-verification-skill` as its own small PR before the next feature piece, so verifiers stop rebuilding their checks every piece (asked 2026-12-05).
- **Secrets never block a build.** A piece that needs an API key, a WhatsApp number or a model key is built and tested against a local fake (a stand-in server, a recorded response) with the key read from config. The handoff ends with a "plug your key here" step. Only work that needs Mohamed to create or own a cloud account (AWS setup, a domain purchase) stays `needs-mohamed` (asked 2026-12-05).
- **Measured numbers.** Any claim about speed, size or cost is measured with a baseline and explained, per `pstack:benchmark-checklist` and `pstack:principle-explain-the-number`. Never report an estimate as a measurement.
- **Decision trail.** Keep a `pstack:show-me-your-work` trail for every task at this level.
- **Budget.** At most 6 subagents per piece, counting every explainer, panel runner, judge, reviewer, verifier and fix agent. Tell each delegate how many agents it may spawn (default zero). A change with an architect panel uses 5 (two panel runners, one builder, reviewer, verifier), which leaves one fix round; an arena on a measured number also uses 5 (two runners, judge, reviewer, verifier). When a finding needs more, mark it `blocked` instead of going over. Mohamed can raise the budget for one task by saying so.
- **Servers.** One dev server per worktree, ports from 3200 up. Stop every server and port you started when the piece stops, except the handoff's own (five parallel servers once stalled the machine). Stop the handoff's server and worker before running a test suite: a worker left running beside tests acts on the test rows (DSR, 2026-12-10, it emailed bank-reply alerts about test runs).
- **Clean up after every run.** When a piece is merged, rejected or a check run ends, remove what it left: servers and workers, worktrees and local branches of merged work, scratch files, downloaded data (real customer data first), handoff pages of merged PRs, test reports created in any environment. Keep only what is needed later: open PRs and their remote branches, the decision trail, and memory. Say in one line what was removed and what was kept (asked 2026-12-10).

### Speed

Mohamed's main complaint is speed (2026-12-10). Measured that day on alameen: pieces took 3–7 h, 10–15 agents ran at once on one laptop, every heavy step queued on one lock, and swap reached 80%. The scripts named here live in this skill's folder.

- **Gate every start on the machine.** Run `preflight.sh` before starting a piece, a slot or a stack; it checks free RAM, swap, btrfs metadata and /tmp. When it fails, wait for a running piece to finish. Never start anyway. At most 3 pieces build at once on the laptop, counting pieces in other sessions (`list_sessions`), not only this session's slots. A project's settings may set a lower `slots:` cap.
- **Heavy jobs go through `heavy.sh`.** Installs, image builds, stack starts, full verify runs, Playwright, and full typecheck or test suites run as `heavy.sh <cmd>`, never with a hand-written `flock`. One-file lint, one test file, `git` and `gh` run without it. `heavy.sh` keeps the lock away from daemons the command starts, and logs wait and run time to `~/.cache/autopilot/heavy.log`. Waits over 10 minutes there mean too many pieces are running.
- **Warm installs.** A new worktree gets its dependencies from `warm.sh <main checkout> <worktree>` (a btrfs reflink: seconds, no extra disk). Install only when it exits 2 (lockfile differs), and then under `heavy.sh`. Copy reusable build outputs the same way when their sources match.
- **Long jobs in the background.** Any command that can pass 2 minutes (install, build, verify, test suite) runs with `run_in_background` and is read when it ends. Meanwhile do the next independent step. A foreground command must never hit the 10-minute Bash cap: 12 did on 2026-12-10, stalling their agents for 2 hours.
- **Waiting is the cost, not working** (measured 2026-12-12 with `wall-report.py` over the alameen pieces of 2026-12-10: about 80% of a piece's hours were agents waiting, 10% model work, 8% commands running). The cuts live in `~/.agents/playbooks/autopilot.md`: builders run nothing live, gates start together, a verifier agent only for core, one live verify per head, the lead handles small fixes, a draft PR opens early, no base merge unless base touched the piece's files, and the tick nudges a stalled session after 10 minutes.
- **Cloud sessions read the repo's copy of these rules, not the laptop's.** The six cloud pieces of 2026-12-12 ran on a copy last refreshed the evening before, so none of that day's waiting cuts applied. `cloud-sync.sh <project>` copies them into the repo and pushes one commit straight to `base`, no PR; claude-config's `sync.sh` runs it by itself on every laptop session start and end whenever the rules changed, so a refresh is never a piece. `--check` says whether the repo is behind; `--pr` opens a PR for a base that refuses direct pushes.
- **Merge train.** One piece merges at a time. A ready piece brings `base` in only when `base` changed a file it touches or a shared file (package.json, lockfile, seeds, verify scripts), or the forge demands an up-to-date head. After a clean merge the lead reruns the changed-only verify and waits for CI. Only a conflict resolved in code gets a fresh verifier. **Ready pieces that share files land as one batch**, not one after another: owners stop at ready, the root merges their branches into one `batch/…` branch, resolves the overlaps once, runs one full verify, and merges one PR with `--merge` so each piece's PR shows as merged (steps and limits in the playbook). Each piece is still built, reviewed and verified alone on its own small PR, so the size cap holds per piece; only the landing is shared. A piece that breaks the batch is dropped from it and the rest land. Never one agent building several pieces as one PR: one bad feature would block the rest and the parallel builds are already the fast part. A piece alone, or pieces with no file in common, merge on their own in PR-number order. A merge that overlaps only in list lines every piece adds to (version, id lists, snapshot, verify group lists) gets typecheck, unit tests and CI, not a live verify; `base` gets one full verify when the train is empty. Measured 2026-12-12 on six cloud pieces: built and verified in 8 to 29 minutes each, then 17 to 32 minutes per place in the train, 150 minutes for the last.
- **Never idle on a question.** While an `AskUserQuestion` waits, keep building whatever doesn't depend on its answer. When the piece reaches its handoff or a blocker only Mohamed can clear, call `PushNotification` with one line on what he must do. Never end a turn on "tell me when": the reversible next step is already done (see the global CLAUDE.md). In full send, take the recommended option after 15 minutes with no answer and list it under "Decisions to check".
- **Wait on what you started.** Start the command with `run_in_background` and act on its notification. Never wait in a foreground `until` or `while` loop or a chain of `sleep` calls. When a script itself must wait, it waits on a saved PID (`tail --pid`), an exit file, a log line or a port, always under `timeout`. Never wait in a loop on `pgrep -f`: the loop's own shell matches the pattern, so it never ends. The `no-pgrep-wait` hook in claude-config refuses that pattern.
- **Start from base.** A cloud session's first step is `git fetch origin <base>` and merging it into the session branch, before any skill, build or verify runs: the branch is cut from the default branch, which can lag `base` by a release.
- **Clean exit.** A subagent stops every background task it started before it reports. When its PR merges, a piece session stops its subagents, background shells, servers and stacks before it ends its turn, so the session can be archived.
- **Stuck sessions get stopped.** When `archive_session` refuses a merged piece's session for live work twice, 10 minutes apart, run `stop_session` on it, then archive. Never keep retrying the archive for hours.
- **Scope every step to the change** (asked 2026-12-11; measured that day over 90 alameen sessions: stack starts 6.7 h, verify runs about 12 h, while 26 of the last 30 merges touched no server or front code). Build only what changed: a worktree reuses a cached build whose source stamp matches. Verify only what changed: builders, verifiers and fix rounds run the project's changed-only verify (alameen: `verify.mjs --changed`), and the full pass runs once, at the PR's head before merge. Typecheck, lint and tests run on the affected projects only (`nx affected`), never the whole repo. After a base merge in the merge train, rerun only the features both sides touched. A verifier's brief names the piece's features and handoff steps, not "verify everything". A flaky step is a bug: file it and fix it before it costs more reruns.
- **Measure, then cut.** `wall-report.py` in this skill's folder splits each piece's wall-clock time into waiting on background work, waiting on Mohamed, model work and commands; `time-report.py` breaks the command time down by step (stack start, verify, installs, agents). Run both at the start of every speed review and after a change meant to save time, and report the before and after.
- **Slow is a finding.** When a step runs past twice its usual time, say in one line which step and why, then cut the work. A piece past twice the project's median time is slow by rule (see the playbook's tick change).

### Past misses

Real cases where the level got something wrong; a task that matches one gets the named step automatically.

- **Built 75 minutes of fake data that would have shipped to the real app.** Alameen B7 (#182, 2026-12-13): 528 lines of sample data were written in 5 minutes; the other 70 went on four full verify passes (about 13 min each), each failing on a different side effect of 265 new rows (the API rate limit, the Today queue flooded past verify's top-50 probes, the 48-hour strip, back-dated matches). Nobody checked who else runs `seed.mjs`: the desktop app's provisioning and `deploy.sh` do, so the fake market would have landed in the real workspace with nothing to remove it. Mohamed dropped the piece; the catch-up page already has enough data to show each feature. `blast-radius` on the script the piece edits would have found the shipped callers before any code. After the first failure, rerunning only the failing groups (`verify.mjs --only`) would have cut the rest. Sign: a piece adds data or edits a dev script that shipped code also runs, or a fix round reruns the full pass.

- **Rebuilt and re-verified everything for one-feature pieces.** Alameen, 2026-12-04/11: every new worktree rebuilt Twenty's server and front (median 6 min, up to 16), although 26 of 30 merges changed neither, and every builder, verifier and fix round ran the full verify (142 steps, about 5 min), with more failed runs (85) than passing ones (67) from flaky steps (#136). A shared build cache, changed-only verify and fixing flaky steps would have cut most of it. Sign: `time-report.py` shows stack start or verify as the top bucket.

- **Fixed flaky verify steps one race at a time.** Alameen, 2026-12-11/13: three PRs (#146, #152, #179) each fixed the flake its author saw first; #146 hardened every save-then-read step, yet 5 of 8 laptop runs still failed at `person-in-table` from a different race (#152), and the six `post-*` steps failed on every cloud run until #179. Each round cost reruns across every open piece. Logging every failed-then-passed step by name, and fixing the whole list in one PR, would have closed it in one round. Sign: a verify step fails, then passes on rerun with no code change.

- **Every piece edited the same shared lines, so the merge train re-merged base over and over.** Alameen swarm, 2026-12-12 (#60 #63 #66 #67 #68 #69): the first three pieces merged in 30–66 min; the last three took 96/119/151 min because they re-merged develop 3, 4 and 5 times (15 rounds, each a verify pass plus CI, about 3–4 h). Every piece bumped the app version in `package.json` and hand-picked a seed id block, so every base merge conflicted, and the swarm brief asked for a full pass after every base merge. #66 cost $15.5 against $5.9 for #67, which re-merged once. Fixed by #173 (only the head of the train does the final base merge), #174 (`--after-base-merge` reruns overlapping groups only) and #176 (no version bump or seed block per PR). Sign: a piece re-merges base more than once, or two open PRs change the same counter, version or list line.

- **Cloud sessions started from `main`, which lags `develop`'s setup.** Alameen, 2026-12-11 and 12-13: a cloud session's branch is cut from the default branch, `main`, but skill and tooling fixes land on `develop` and reach `main` only at a release. #137 had to be copied to `main` as #138; on 12-13 a session cut from `main` was 21 commits behind, missing pstack (#172), `train.mjs` (#173), shared builds (#175) and changed-only verify, so `/pstack:automate-me` did not exist. Merging `origin/develop` before anything else fixed it. Sign: at session start, `git log HEAD..origin/develop -- .claude alameen/dev` is not empty.

- **Spent the piece waiting, not working.** Alameen, 2026-12-10: B95, B96 and B97 each spawned 3 or 4 verifier agents, one per new head, and took 2 to 4 hours from PR open to merge; builders, leads and verifiers each ran the live stack on the same head; 518 foreground poll loops cost 14.4 h; B97 sat 42 minutes on a dropped API connection. One live verify per head, gates started together, background waits and the 10-minute stall nudge would have cut most of it. Sign: `wall-report.py` shows waiting on background above half of a piece's time, or a piece has more than one verifier agent.

- **Fixed one user of a shared component, missed the others.** LMS PR #66 (2026-10-21) fixed LTR/RTL in the text lesson editor only; course, track, resource, playbook and announcement editors kept the bug until PR #78 (2026-10-29). `blast-radius` would have listed every editor using the shared rich editor. Sign: the fix lands in a component or helper other pages use.

- **Ran independent pieces one after another, and the main session never opened pstack's playbooks.** WatchItOut full send, 2026-12-04/05: B7 and B8 needed only B1 but waited behind B6 (8 h), about 8–10 h lost; the rule list here had replaced poteto-mode's steps, so Feature's throughput checkpoint never ran. Fixed by moving the steps back to pstack playbooks plus `~/.agents/playbooks/autopilot.md`, and 3 parallel slots in full send. Sign: a run builds one piece while another buildable piece has all its blockers merged, or the todolist has no bundled playbook steps.

- **Ran more pieces than the laptop holds.** Alameen, 2026-12-10: the orchestrator started 9 pieces against a 3-slot rule, so 10–15 agents were active at once. Swap reached 80% and every heavy step queued on one lock; a hung verify and a qemu VM each held that lock for 10+ minutes. During the run a reboot and two app restarts killed a builder and two verifiers mid-run, and pieces took 3–7 h each. `preflight.sh` and the 3-piece cap across sessions would have queued them instead. Sign: more than 3 piece sessions active, or waits over 10 minutes in `heavy.log`.

- **Wait loops that never end kept merged sessions alive.** Alameen, 2026-12-10/11: 38 background loops like `until ! pgrep -f up.sh; do sleep 5; done` matched their own shell and never ended. Merged sessions then refused to archive for hours: #95 from 21:38 until past 01:54, and B6c, #99 and B16 the same way. The orchestrator retried the archive about every 20 minutes. Waiting on a PID with a timeout, stopping background tasks before reporting, and `stop_session` after two refusals would each have ended it. Sign: an archive refused for live work after the PR merged.

When the user runs `automate-me` or asks to refresh past misses: look through this workspace's transcripts (results the user corrected, reopened fixes, redone work) and the projects' PR history (later PRs that complete, fix or revert earlier ones). Add an entry only with evidence, and only when the same miss happened twice or once at real cost: what went wrong, which step would have caught it, the sign to watch for. Delete entries that prove wrong.

## Projects and sources

Every project autopilot works on has a settings file in `~/.claude/skills/autopilot/projects/<name>.md` (synced with the rest of this config, so both laptops see it). Read it first. If a project has none, ask once through the question tool and write it.

```
dir:       local checkout path
repo:      owner/name on GitHub
profile:   work | personal  (git-profile to switch to)
base:      develop          (PRs go here)
release:   main or master   (release PRs base → release)
core:      paths or areas that always get the architect panel and an Opus builder
verify:    verify skill path, or the commands that prove a piece
handoff:   where handoff pages go and how the app runs
inbox:     the page that lists every piece and its state (optional)
notebook:  an Obsidian folder whose CLAUDE.md to keep in step (optional)
sources:   one or more, each with its own filter
schedule:  manual | cron hours (e.g. hourly 08:00–19:59 Africa/Cairo)
state:     optional; default ~/.claude/orchestrate/<project>
traps:     bug classes past reviews kept finding; every builder brief carries them, each piece adds new ones
```

**Sources** say where pieces of work come from. A project can have several.

- **github**: open issues matching a label and/or milestone. A piece is **buildable** when every issue in its `blocked_by` list (`gh api repos/<repo>/issues/<n>/dependencies/blocked_by`) is closed and it has no assignee. Take the lowest-numbered one, skipping pieces whose only output is sample or test data, fixtures or dev tooling: those don't change what Mohamed or a user can see or do, so full send never picks them (list them under needs-mohamed with one line on what they'd give him) and at the keyboard ask before building one (B7, 2026-12-13, dropped after 75 minutes). Claim it by assigning it and commenting "Autopilot: building".
- **slack**: one channel (and optional people) read through the Slack connector from the last timestamp onward, threads included. Read every message and attachment before proposing anything; download attachments with `slack_read_file`, open each with Read; an error-log CSV is evidence for a bug. Never post, react or message anyone.
- **whatsapp**: a group or number, optionally only messages matching keywords. Needs a WhatsApp connector or webhook in the session; until one is connected the source is skipped and the run says so.
- **alerts**: an alert feed (error tracker, uptime or cloud alarms) given by URL or connector. Each new alert becomes a bug piece, deduplicated by its fingerprint.

For every non-GitHub source, sort each new item:
- **Buildable**: a clear change or bug in the project that a PR can answer.
- **Needs Mohamed**: questions, access requests, fixes to production data, priority calls, anything unclear after reading the code. Write a draft reply in Mohamed's voice into the inbox.

Each piece is its own cycle: its own worktree, branch, PR, handoff and inbox card. Never fold two pieces into one PR.

State per project lives in its `state` folder: `state.json` (last read position per source, and one entry per piece: source link, quote, status `needs-mohamed | building | ready | blocked | accepted | rejected`, branch, port, handoff, PR), and `trail/<piece>.tsv`. A piece left `building` by a run that died resumes from its branch and trail, per poteto-mode's Session pickup playbook.

## Commands

- `/autopilot`: take the next piece from the project's sources and build it to the handoff. With no project named, use the one whose `dir` contains the working directory.
- `/autopilot <piece>`: build that piece (issue number, plan id like `B5`, or inbox slug).
- `/autopilot status`: one table per project: building, waiting at handoff, open PRs with CI state, next buildable, blocked with their blockers, needs-Mohamed items.
- `/autopilot ok [piece]` (or "ok", "accept", "open the PR"): the before-PR question, then open the PR, watch it, start the next piece.
- `/autopilot reject [piece] <why>`: record why, stop its server; if the why asks for changes, rebuild on the same branch; otherwise close it, remove the worktree and branch, and mark `rejected`.
- `/autopilot fullsend [project]`: build, babysit, merge and move on to the next piece until none is left or a limit hits (see Full send).
- `/autopilot schedule <project>`: install or update the project's cron line from its `schedule` setting (see Scheduled runs).

## Building one piece

1. Switch to the project's `profile` without asking (git-profile reads it from this settings file; a scheduled run already has it). Fresh pull of `base`; new worktree beside the checkout named for the piece, on a new branch. A piece whose blocker is approved but not merged builds on the blocker's branch, and the handoff says so.
2. Run **The level**.
3. Hand off as a click-through HTML page, not prose, starting from `handoff-template.html` in this skill's folder:
   - One button per change opens the exact page, with auto-login and seeded data, plus a line on what to look for. Buttons, the look-for line and download links stay in a fixed top bar; the page loads in a full-height frame below.
   - Give each pair of steps its own record; never let a step change data an earlier step shows. When a step saves as one user and the next views as another, switch automatically. Sign in again on every click; never cache who is signed in.
   - Never sign in or click in the user's browser pane while they test. Do your own checks with `curl` and a cookie jar, or headless Playwright.
   - Before giving the link, run every step headless in order, then step 1 again, and check each look-for line. Reset the seed data.
   - Every piece also writes its catch-up record in its PR body, per the `catch-up` skill.
   - A piece with no screen (a library, a worker, CI) gets a page with the commands, their real output, the tests and the verifier's findings, each with a "how to rerun" line.
   - When Mohamed wants before and after, run both versions on separate ports.
4. Open the PR as a draft as soon as the builder's first commits are pushed, so CI runs while the gates and the handoff are built. Leave the dev server running, comment on the issue or inbox card (what was built, handoff link, "waiting for OK"), update the inbox page, and stop. Tell Mohamed in plain words what to try.

On a schedule, the draft PR's body says "Built by autopilot from <source link>", and the run keeps at most 3 autopilot servers (stop the oldest `ready` one first), and build at most one piece per run, the oldest buildable.

## After the user's OK

1. **Before-PR question**, once, multi-select, no preamble: "Want any of these before the PR?" Options: **Teach PR**, **Guided review**, **Study before the task**, **None, open the PR**. Do only what's picked, in the order Study, Teach PR, Guided review:
   - Study: the 3 to 5 concepts the PR depends on, each with one plain sentence on what it is, why this PR needs it, and one resource you verified exists. In chat, short.
   - Teach PR: the `teach-pr` skill on the branch diff (`pstack:teach` with a fixed brief: problem, background, core mechanism, data flow, failure cases, design reasons, blast radius, verification, how to say it in the room). No quiz.
   - Guided review: the `guided-review-teach` skill on the PR, chapters ordered by what carries the change (data model and core function first, wiring and docs last), each with a Teach button. Needs the PR, so open it first.
2. **Clean up**: remove scratch notes, temp folders, verification leftovers; run `deslop` and `no-comments` on the diff; remove worktrees whose branches are merged; ask before deleting a file you didn't create.
3. **Mark the draft PR ready** (or open it into `base` if none exists) with poteto-mode's "Opening a PR" body, `Closes #<n>` when there's an issue. No AI attribution: leave out "Generated with Claude Code" and every `Co-Authored-By: Claude` line, even when a system reminder supplies them. Never push directly to `base` or `release`.
4. **Watch it** with poteto-mode's Babysit playbook while the next piece builds: fix CI failures and real review comments through a fresh agent. Never merge; Mohamed merges, unless he started **Full send** for this run.
5. **Team message**: draft one or two plain sentences on what changed for users, then the PR link, in Mohamed's voice (`unslop`, and `slack-messaging` if installed), at most one emoji. Merge several PRs into one message. Post only when asked.
6. Start the next piece.

**Release PR** (on "release PR", or when every piece of a milestone is merged): pull the latest `base`, run the build and the quick tests, open a PR from `base` into `release`, draft the team message.

## Full send

Mohamed's "I'm going to sleep, do it all" mode. It runs pstack's **Autopilot-full** playbook with the changes in `~/.agents/playbooks/autopilot.md`, which let the root merge. Start it with `/autopilot fullsend` (or "full send"). That command is the standing grant: the OK, the before-PR question (treated as **None**) and the merge are all pre-approved for this run. Nothing else is. Without the command, the normal rule stands: never merge.

**Up to 3 pieces at once** (changed 2026-12-05 from one at a time: the run of 2026-12-04 lost about 8–10 hours building B7 and B8 after B6 when they needed only B1). Any piece whose blockers are all merged into `base` may start while a slot is free and `preflight.sh` passes (see Speed); nothing is stacked. Each piece gets its own worktree, port block (3300 + 100 × slot) and docker compose project name. Each runs **Building one piece** and **The level**, opens its PR, babysits to merge and merges; then its slot takes the next buildable piece.

1. **Before starting**, say in one line how many pieces are buildable now and the limits below. Write the objective into `notes.md` in the project's state folder and restate it in the todolist so it survives context loss. If this session cannot wake itself after a turn ends, say so now and run only the current piece, with no unattended waiting.
2. **Replace the handoff with proof.** Nobody is clicking, so the handoff page is still built (Mohamed reads it in the morning) and the PR body carries the catch-up record per the `catch-up` skill, but the gate is every handoff step run headless (by the fresh verifier on core pieces, by the lead otherwise), plus the second-opinion review. Both must be clean at the PR's head.
3. **Open the PR** into `base` with poteto-mode's "Opening a PR" body and no AI attribution, as in After the user's OK, steps 2 and 3. Then babysit per poteto-mode's Babysit playbook in `drive` mode, with these additions to its "never rebase" rule: the piece's own agent may rebase and push `--force-with-lease` to its own branch only.
4. **Merge only when all of these hold at the same head SHA:** CI green; the gates clean at that head per the playbook's verify change, with the full verify pass green there (or at the head before a list-lines-only merge of `base`, per the merge train in Speed); no unresolved review threads; no conflict; the branch up to date with `base` where the merge train in Speed requires it; `blast-radius` and `interrogate` ran where The level calls for them. Merge with `gh pr merge <n> --squash --delete-branch`, into `base` only; a batch PR merges with `--merge` so each piece's PR shows as merged. Never use `--admin`, never bypass a required review or branch protection, never merge into `release`, never merge a PR autopilot did not build. If the forge demands a human approval, that PR waits: record it `needs-mohamed`, and move on.
5. **After the merge**, pull `base`, confirm its CI is green, update state, the inbox and the issue (comment and close it), remove the worktree and branch, stop the piece's servers, subagents and background tasks (see Clean exit), then start the next piece. A red `base` CI after a merge stops the whole run: do not build on a red base.
6. **Limits.** Two fix-forwards per PR; on the third finding the piece is `blocked` with its evidence, left unmerged, and the run moves to the next piece that does not depend on it. Six agents per piece as usual. Stop the run after two blocked pieces in a row, after 8 merged pieces (Mohamed can say a different number), or when no buildable piece is left. A flaky check gets one rerun.
7. **Never** merge a piece whose verification found an error you could not fix, post to Slack or anyone, delete data, or touch anything outside the project's repo and state folder. Production-data fixes and questions stay `needs-mohamed` with a draft reply.
8. **Brief owners from the file, and read the run from the script.** Send each owner `owner-brief.md` as written with its blanks filled; add no verify or merge instructions of your own. On every tick run `train.py status <project>` and do what it prints: `batch:` lands those PRs together per the playbook, `merge alone:` merges that one, `hold` waits for a piece that shares files, `STUCK` gets a "continue" message and then `blocked`. It reads GitHub only, so it works the same in the cloud.
9. **Keep awake with a tick.** While a PR waits on CI or reviews, do not block on a sleep: schedule the next check with `ScheduleWakeup` (dynamic `/loop`), about every 5 minutes for CI and every 20 when idle, and re-read this section and the objective each time. Each tick judges progress by side effects (a push, a trail row, a CI state change), and a piece with none for 60 minutes is marked `blocked` and the run moves on.
10. **Morning report.** Open with the output of `train.py report <project> <hours since the run began>` (minutes from start to PR open and to merged per piece, and how many times each merged `base`), so each run is compared with the last by the same numbers. Then, at the end, or when stopped, catch Mohamed up per `ketchup-real` (on the laptop, in a project with a catch-up page; otherwise `pstack:ketchup-video`): a table of pieces with PR link, state (merged into which branch, whether it is live on `release`), what was verified, blocked pieces with evidence, `needs-mohamed` items, and "Decisions to check". Draft the team message but don't post it.

`/autopilot stop` (or any "stop") ends the run at once: no new piece, no merge, the current piece's agents told to write nothing more.

## Scheduled runs

`run.sh <project>` in this skill's folder runs one unattended pass. It reads the project's `schedule` line and exits when the schedule is `manual` or the hour is outside the window (`FORCE=1` overrides both), takes a lock so only one run happens at a time, sets the project's git and gh identity for that run only through environment variables (it never flips the global account, so Mohamed's open sessions keep theirs), and starts `claude -p` with Slack, Gmail and Calendar write tools disallowed. `DRY_RUN=1` prints what it would run. With no project it runs `lms` (the work laptop's old cron line).

`/autopilot schedule <project>` runs `schedule.sh <project>`: it installs an hourly systemd user timer (`autopilot-<project>.timer`) where systemd exists, else a crontab line. `schedule.sh <project> --remove` takes it out; `schedule.sh --list` shows what is installed. A `manual` project is refused.

A scheduled run: the identity is already set, so don't run `git-profile`; read each source from its last position, sort new items, build at most one buildable piece through **Building one piece**, update the inbox and state, stop. Logs go to `<state>/logs/`.

## Working habits

- **Ideas**: when the user asks for ideas or "what do other products do", build a picker before anything: 6 to 10 real components from well-known products, each a card with a real screenshot marked with arrows on the borrowed part, one plain sentence on what the user would get, and a checkbox, grouped by problem, with a notes box. After the picks, draw them on the Claude Design canvas, build them, then hill-climb against the source screenshots with 3 judges on different models per round. Prefer ideas that guide users over ideas that gate them.
- **Speed**: see Speed under The level. Don't play sounds.
- **Replies**: open with the plain answer in one or two sentences, the way `/pstack:bro` puts it, then the details. Plain words, short. Whenever a reply names a PR, give its state: open or merged, which branch it targets, and whether it's live on `release`. A progress update is one or two sentences; a final reply (what changed, how it was verified, the URL or PR, open decisions) is about ten lines.
