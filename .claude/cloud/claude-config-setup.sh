#!/usr/bin/env bash
# The whole cloud setup, as a project SessionStart hook or the environment's setup script. Holds no rules:
# it finds this repo and runs bootstrap.sh, so a cloud session follows the same files as the laptop.
# Copy this file once into a project as .claude/cloud/claude-config-setup.sh; it never needs a refresh.
# The repo is found, in this order: CONFIG_DIR; a checkout the environment already attached (add da5ater/claude-config
# to the environment's repositories); ~/claude-config; a clone with CONFIG_TOKEN (fallback only). CONFIG_REPO_URL overrides the URL (tests).
[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0
URL="${CONFIG_REPO_URL:-https://github.com/da5ater/claude-config}"
is_cfg() { [ -x "$1/bootstrap.sh" ] && git -C "$1" config --get remote.origin.url 2>/dev/null | grep -q 'claude-config'; }
C=""
for d in "${CONFIG_DIR:-}" "$HOME/claude-config" "${CLAUDE_PROJECT_DIR:+$CLAUDE_PROJECT_DIR/../claude-config}"; do [ -n "$d" ] && is_cfg "$d" && { C="$d"; break; }; done
if [ -z "$C" ]; then
  for d in $(find "$HOME" /workspace /workspaces /repos /mnt /tmp -maxdepth 3 -type d -name claude-config 2>/dev/null | head -20); do is_cfg "$d" && { C="$d"; break; }; done
fi
if [ -n "$C" ]; then
  timeout 30 git -C "$C" pull -q --ff-only 2>/dev/null || echo "setup: could not update $C, using what is there"
elif [ -n "${CONFIG_TOKEN:-}" ]; then
  C="$HOME/claude-config"
  timeout 90 git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$CONFIG_TOKEN" | base64 -w0)" clone -q --depth 1 "$URL" "$C" 2>/dev/null || echo "setup: could not clone with CONFIG_TOKEN"
else
  C="$HOME/claude-config"
  timeout 90 git clone -q --depth 1 "$URL" "$C" 2>/dev/null || echo "setup: no claude-config checkout found and the clone failed. Add da5ater/claude-config to the cloud environment's repositories."
fi
[ -x "$C/bootstrap.sh" ] || { echo "setup: claude-config is missing and this repo carries no copy of the rules."; exit 1; }
[ "$C" = "$HOME/claude-config" ] || ln -sfn "$C" "$HOME/claude-config"
"$C/bootstrap.sh" >/dev/null 2>&1 && echo "setup: claude-config ready at $C ($(git -C "$C" rev-parse --short HEAD))" || echo "setup: bootstrap reported gaps, run $C/doctor.sh"
