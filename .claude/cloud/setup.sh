#!/usr/bin/env bash
# SessionStart hook. On Mohamed's laptops it does nothing: the real
# ~/.claude and ~/.agents setup is there. In a cloud session (or any machine
# without that setup) it points the home paths the skills use at the copies in
# this repo, then prints the cloud rules so the session loads them.
R="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
C="$R/.claude/cloud"
if [ "${CLAUDE_CODE_REMOTE:-}" != true ] && [ -e "$HOME/.agents/playbooks/autopilot.md" ]; then
  exit 0
fi
# A cloud session's branch is cut from the default branch, which can lag
# develop's skills and tooling by a release. Merge develop before anything
# reads them; skip a dirty tree and back out of a conflict.
if [ "${CLAUDE_CODE_REMOTE:-}" = true ] && cd "$R" 2>/dev/null &&
   [ -z "$(git status --porcelain --untracked-files=no 2>/dev/null)" ] &&
   timeout 60 git fetch -q origin develop 2>/dev/null &&
   [ -n "$(git rev-list -1 HEAD..FETCH_HEAD 2>/dev/null)" ]; then
  git merge -q --no-edit FETCH_HEAD >/dev/null 2>&1 \
    && echo "setup: merged origin/develop into $(git branch --show-current)." \
    || { git merge --abort 2>/dev/null; echo "setup: merging origin/develop failed (conflict or git error); merge it by hand before other work."; }
fi
# Rules, skills, playbooks and the model sheet come from da5ater/claude-config, the same files the laptop uses.
# claude-config-setup.sh finds the claude-config checkout the environment attaches (or clones it) and runs its bootstrap.sh; this repo keeps no copy.
if [ "${CLAUDE_CODE_REMOTE:-}" = true ]; then
  "$C/claude-config-setup.sh" || echo "setup: claude-config did not load: autopilot and the other skills are missing. Add da5ater/claude-config to the cloud environment's repositories and restart the session."
  # The project's own autopilot settings file (traps cloud pieces add to it) is the one thing that stays in this repo.
  mkdir -p "$HOME/.claude/skills/autopilot/projects" 2>/dev/null
  for f in "$R"/.claude/skills/autopilot/projects/*.md; do ln -sf "$f" "$HOME/.claude/skills/autopilot/projects/$(basename "$f")"; done
fi
# settings.json enables pstack, but a fresh cloud container never installs it,
# so autopilot would run without poteto-mode and its playbooks.
if command -v claude >/dev/null && ! claude plugin list 2>/dev/null | grep -q 'pstack@pstack-claude'; then
  ( cd "$R" &&
    timeout 150 claude plugin marketplace add michael-denyer/pstack-claude >/dev/null 2>&1
    timeout 150 claude plugin install pstack@pstack-claude --scope user >/dev/null 2>&1 ) \
    || echo "pstack did not install: run 'claude plugin install pstack@pstack-claude --scope user', then /reload-plugins."
fi
# Node 24, yarn, docker and the root install for cloud sessions (#164); never on a laptop.
if [ "${CLAUDE_CODE_REMOTE:-}" = true ]; then
  "$C/bootstrap.sh"
fi
cat "$C/CLAUDE.md"
# This session started before the clone existed, so hand it the rules now instead of waiting for the next session.
if [ "${CLAUDE_CODE_REMOTE:-}" = true ]; then
  for f in "$HOME/.claude/AGENTS.md" "$HOME/.agents/playbooks/environments.md" "$HOME/.claude/pstack-models.md"; do [ -r "$f" ] && { echo; cat "$f"; }; done
fi
