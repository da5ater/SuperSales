#!/usr/bin/env bash
# SessionStart hook. On Mohamed's laptops it does nothing: the real
# ~/.claude and ~/.agents setup is there. In a cloud session it merges develop
# and starts docker and the installs. The rules and skills are not copied here:
# they come from da5ater/claude-config, which the cloud environment attaches and
# links into ~/.claude with its own bootstrap.sh before the session starts.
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
if [ -e "$HOME/.agents/playbooks/autopilot.md" ]; then
  echo "rules: from claude-config ($(readlink -f "$HOME/claude-config" 2>/dev/null || echo "$HOME/claude-config"))."
else
  echo "rules: missing. This session has no claude-config: add da5ater/claude-config to the cloud environment's Repositories and start a new session."
fi
