<!-- BEGIN claude-config baseline (generated; edit ~/claude-config, not this block) -->
baseline-id: 58c521c
# Mohamed's agent instructions

One file, shared by Claude Code, Codex and T3 Code (T3 Code runs those two). Tool names below are Claude Code's; use the nearest equivalent in another agent. Agent-only additions live in `codex/AGENTS.codex.md` and in `CLAUDE.md`.

At the start of every session, before any other work, load the `git-profile` skill and switch accounts as it says: it takes the profile from the project's settings file when the folder has one, and asks with `AskUserQuestion` (Work (Dopay) or Personal) only when it does not.

## Don't make Mohamed wait, and don't wait on him (asked 2026-12-12)

Measured over 75 sessions: 180 times a session ended its turn and sat more than 5 minutes for his next word, 90 hours in total.

- **Never end on "tell me when".** Do every reversible next step and report it: commit, push your own branch, open a draft PR, draft a release PR, fix a follow-up you found, clean up. Only these wait for his word: marking a PR ready, merging, posting or sending to people, deleting data or files you did not create, spending money, and anything on production.
- **Ping him when you need him.** When a turn ends on something only he can do (a handoff to try, a question, a blocker, a sudo command), call `PushNotification` with one line that leads with what he must do. Not for routine progress, and not when he answered within the last few minutes.
- **Resume yourself after a usage limit.** When a run has to pause for a usage limit, save where it stands, schedule a one-time wake-up for just after the reset time (`mcp__scheduled-tasks__create_scheduled_task` with `fireAt`, or `ScheduleWakeup` when the reset is under an hour away) with a prompt that names the folder, the branch and the next step, and say when it will resume. Never end on "say continue when your limits are back".

For any feature, fix or PR work, or when the user says /autopilot or "next piece", load the `autopilot` skill first and follow it. Skip it for questions, business, notes and other non-code work.

## Disk use (this laptop)

`/home` is btrfs and runs near full; its metadata space filling up once blocked every install while `df` still showed 54 GB free (2026-12-10). `/run/media/mohamed/storage` is a 580 GB NTFS drive (fuseblk): symlinks work but chmod is ignored, so Postgres, docker volumes and fast builds can't live there.
- Builds, `node_modules`, worktrees in progress and databases stay on `/home`.
- Archives, old handoff pages, recordings, datasets, downloads and checkouts no longer being worked on go to `/run/media/mohamed/storage`.
- When a piece ends, remove its worktree, its handoff servers and stacks, and its temp files; move a handoff page to storage once the PR is merged or rejected.
- Before a heavy install, check `btrfs filesystem df /home`; if metadata is over 90% used, tell Mohamed instead of starting it.

## Manual PR review and merge blocker

- A pull request must not be merged until Mohamed has manually reviewed its current changes and explicitly says `merge` for that pull request.
- Agent review, passing tests, and CI do not satisfy the manual review requirement.
- New changes after manual review require Mohamed to review those changes before merging.
- Do not enable auto-merge or bypass this blocker.

## Laptop or cloud

The rules are the same in both. What differs is one table: `~/.agents/playbooks/environments.md`. Read it when `CLAUDE_CODE_REMOTE=true`, and never keep an environment-specific copy of a rule anywhere else.

## Personal skills and `pstack:automate-me`

When `pstack:automate-me` (or anything else) writes a personal skill such as `<handle>-mode` into `~/.claude/skills` or `~/.agents/skills`, skip its step 6 (worktree and PR). The next `link.sh` run moves a new skill folder into this repo, and the sync commits and pushes it, so every machine and every cloud session gets it on its own. An existing `mohamed-mode` is already a link into the repo: edit it in place.

## Where this setup lives

All of it (these instructions, skills, playbooks, settings, plugin list) is the repo `da5ater/claude-config`, checked out at `~/claude-config`. Edit it there, never in `~/.claude`, `~/.agents` or `~/.codex`. `~/claude-config/doctor.sh` says what is missing or stale; `~/claude-config/bootstrap.sh` repairs it.

## Changing this setup (any agent: "add X to my claude config")

Work in `~/claude-config` (clone it and run `bootstrap.sh` if it is not there). Make the change, run `./link.sh` then `./doctor.sh`, add one line to `CHANGES.md`, commit and push to `main`. No PR and no review rounds: this is Mohamed's own tooling. Every other machine gets it at its next sync, a cloud session at its next start.

| He asks for | Where it goes |
|---|---|
| A new skill of his own | `skills/<name>/SKILL.md` |
| A skill taken from someone else | `agents-skills/<name>/` |
| A plugin | its marketplace and name in `settings.json` and `plugins.sh` |
| A hook or a setting | `settings.json` (use `__CLAUDE_CONFIG__` for the repo path) |
| A rule for every agent | this file. Codex-only: `codex/AGENTS.codex.md`. Claude-only: `CLAUDE.md` |
| A change to how autopilot builds | `agents-playbooks/autopilot.md`, quoting the pstack step it changes |
| Something that differs between laptop and cloud | one row in `agents-playbooks/environments.md`, never a second copy |
| A project's autopilot settings and traps | `skills/autopilot/projects/<project>.md` |
| A project to carry the baseline (rules for cloud, Codex, a clean laptop) | `bin/baseline.sh <checkout> --project <name>`, commit the result in the project; `sync.sh` keeps it current |
| A project's verifier, catch-up ledger or private scripts | that project's home: branch `home/<project>` of this repo (`node bin/project-home.mjs path <project>` gives the folder, `push <project> "msg"` saves it). A verifier goes in `verify/` there |
| To drop a skill | delete its folder; `link.sh` removes the dead links |

Never put secrets, tokens or auth files in this repo.

<!-- END claude-config baseline -->
