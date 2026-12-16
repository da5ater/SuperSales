# Laptop or cloud: the only things that differ

Same rules everywhere. Which environment you are in: `CLAUDE_CODE_REMOTE=true` means a cloud session; otherwise a laptop. Each row is one switch. A rule that must differ by environment gets a row here and nowhere else: never a second copy of a playbook.

| Switch | Laptop | Cloud |
|---|---|---|
| Heavy-job guard (`autopilot/preflight.sh`, `heavy.sh`, `warm.sh`, the 3-slot cap) | on: the laptop is shared | off: one piece owns the VM, run heavy jobs directly |
| Git account (`git-profile`) | ask or read the project's profile, switch | skip: the identity is already `da5ater` |
| Start of a session | nothing extra | `git fetch origin <base>` and merge it into the session branch first: the branch is cut from the default branch, which can lag `base` |
| Orchestrate state (`~/.claude/orchestrate/<project>`) | kept across sessions | lost with the VM: put results in the PR and the PR body |
| Push notifications, desktop notifications | on | none |
| Sync of this config (`sync.sh`, the timer, `cloud-sync.sh`) | runs | never runs: setup clones this repo fresh |
| teach-pr, guided-review-teach | all choices | offer only "Study before the task" and "None, open the PR" (they live on the laptop only) |
| Plugins | installed by `bootstrap.sh` | from the project's `.claude/settings.json`, or `claude plugin install` in the setup script |
