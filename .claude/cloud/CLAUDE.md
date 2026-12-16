# Mohamed's setup (cloud sessions)

This repo carries Mohamed's skill setup so cloud sessions work like his laptop. The laptop's own copies stay the source of truth; this branch is a snapshot (claude-setup).

- Git identity is already the personal account (da5ater) in the cloud; skip the git-profile step.
- pstack is installed by the session hook (setup.sh). If `pstack:poteto-mode` is missing, run `claude plugin install pstack@pstack-claude --scope user` and ask Mohamed to run /reload-plugins.
- teach-pr and guided-review-teach live only on the laptop: in the before-PR question, offer only **Study before the task** and **None, open the PR**.
- For any feature, fix or PR work, or when the user says /autopilot or "next piece", load the `autopilot` skill first and follow it. Skip it for questions, business, notes and other non-code work.
- pstack's per-role models come from ~/.claude/pstack-models.md (linked to .claude/cloud/pstack-models.md):

    feature, refactoring: opus
    bug-fix: fable
    perf-issue: fable
    hillclimb: fable
    judgment and prose: opus
    strongest judgment: fable
    how explorer: opus
    how explainer: opus
    why investigators: opus
    why synthesizer: opus
    reflect tooling: opus
    reflect judgment, divergent, synthesizer: opus
    arena runners: opus, sonnet
    arena cross-judge pool: opus, sonnet
    swarm workers: opus
    architect runners: opus, sonnet
    interrogate reviewers: opus, sonnet
    
    default effort: session
    session hook: on

- Laptop-only parts don't apply here: preflight.sh, heavy.sh and warm.sh in the autopilot skill guard a shared laptop; in a cloud sandbox one piece owns the machine, so run heavy jobs directly and skip the 3-slot cap.
