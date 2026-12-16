#!/usr/bin/env bash
# The whole cloud setup, as a project SessionStart hook or the environment's setup script. Holds no rules:
# it fetches this repo and runs bootstrap.sh, so a cloud session follows the same files as the laptop.
# Copy this file once into a project as .claude/cloud/claude-config-setup.sh; it never needs a refresh.
# CONFIG_TOKEN: read-only token for da5ater/claude-config, set as a cloud environment variable. CONFIG_REPO_URL overrides the repo (tests).
[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0
C="$HOME/claude-config"; URL="${CONFIG_REPO_URL:-https://github.com/da5ater/claude-config}"
AUTH=(); [ -n "${CONFIG_TOKEN:-}" ] && AUTH=(-c "http.https://github.com/.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$CONFIG_TOKEN" | base64 -w0)")
if [ -x "$C/bootstrap.sh" ]; then
  timeout 30 git "${AUTH[@]}" -C "$C" pull -q --ff-only 2>/dev/null || echo "setup: could not update $C, using what is there"
else
  timeout 90 git "${AUTH[@]}" clone -q --depth 1 "$URL" "$C" 2>/dev/null || echo "setup: could not clone claude-config (is CONFIG_TOKEN set in the cloud environment?)"
fi
if [ -x "$C/bootstrap.sh" ]; then "$C/bootstrap.sh" >/dev/null 2>&1 && echo "setup: claude-config ready ($(git -C "$C" rev-parse --short HEAD))" || echo "setup: bootstrap reported gaps, run $C/doctor.sh"
else echo "setup: claude-config is missing and this repo carries no copy of the rules."; exit 1; fi
