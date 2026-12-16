#!/usr/bin/env bash
# Run from a project that carries the baseline when the machine has no full install (a cloud session, a clean laptop):
# points the home paths the skills use at the project's copies. Never replaces anything that already exists.
B="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"; P="$(cd "$B/../.." && pwd)"
# The environment's setup script cannot read environment variables, so the token clone happens here, at session start.
# With a read-only token for the private repo in CONFIG_TOKEN, a cloud session gets the full install instead of the copies.
# A cloud machine can start from a saved snapshot, so an existing clone may be old: bring it up to date first.
if [ "${CLAUDE_CODE_REMOTE:-}" = true ] && [ -x ~/claude-config/bootstrap.sh ] && [ -n "${CONFIG_TOKEN:-}" ]; then
  before=$(git -C ~/claude-config rev-parse HEAD 2>/dev/null)
  timeout 60 git -C ~/claude-config -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$CONFIG_TOKEN" | base64 -w0)" pull -q --ff-only 2>/dev/null
  [ "$before" = "$(git -C ~/claude-config rev-parse HEAD 2>/dev/null)" ] || ~/claude-config/bootstrap.sh > ~/claude-config-setup.log 2>&1
fi
if [ "${CLAUDE_CODE_REMOTE:-}" = true ] && [ ! -x ~/claude-config/bootstrap.sh ] && [ -n "${CONFIG_TOKEN:-}" ]; then
  if timeout 120 git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$CONFIG_TOKEN" | base64 -w0)" \
       clone -q --depth 1 "${CONFIG_REPO_URL:-https://github.com/da5ater/claude-config}" ~/claude-config 2>/dev/null \
     && ~/claude-config/bootstrap.sh > ~/claude-config-setup.log 2>&1; then
    echo "home links: full install from claude-config"; exit 0
  fi
  echo "home links: full install failed (see ~/claude-config-setup.log), using the project's copies"
fi
mkdir -p ~/.agents ~/.claude/skills
link() { [ -e "$2" ] || [ -L "$2" ] || ln -s "$1" "$2"; }
link "$B/playbooks" ~/.agents/playbooks
link "$B/pstack-models.md" ~/.claude/pstack-models.md
while read -r n; do [ -n "$n" ] && [ -d "$P/.claude/skills/$n" ] && link "$P/.claude/skills/$n" ~/.claude/skills/$n; done < "$B/core-skills.txt"
echo "home links: ready (playbooks, model sheet, core skills)"
