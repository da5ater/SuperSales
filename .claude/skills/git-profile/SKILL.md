---
name: git-profile
description: This skill should be used at the start of every session, and when the user says "switch to work", "switch to personal", "use my dopay account" or "use da5ater". Asks whether the session is work or personal and switches the git identity and gh account to match.
---

# Git profile

Two GitHub accounts, one per context:

| Profile | gh account | git identity | SSH host |
|---|---|---|---|
| work (Dopay) | `5ater-codes` | mohamed-khater, mohamed.khater@dopay.com | `github-dopay` |
| personal | `da5ater` | Mohamed Dev, vincentvan205ater@gmail.com | `github-personal` |

## Start of every session

Before any other work, run `~/.claude/skills/git-profile/for-dir.sh`. It prints `work` or `personal` when the working folder belongs to a project whose autopilot settings file names its profile (asked 2026-12-12: the question had been asked 19 times). Use that answer without asking.

When it prints nothing, ask with `AskUserQuestion`: "Are we working on Work (Dopay) or Personal?" with options Work and Personal. Never guess from a folder's name or path yourself.

Then run:

```bash
~/.claude/skills/git-profile/switch.sh work      # or: personal
```

Report the identity it prints in one line.

## Mid-session

When the user asks to switch, run the script with the other profile; no need to ask again. Before any `git push`, `gh pr create` or other GitHub write, check `gh auth status` matches the chosen profile. If it does not, switch back before writing.

The shell aliases `dopay` and `personal` in `~/.bash_aliases` do the same thing, but only in interactive shells, so use the script here.
