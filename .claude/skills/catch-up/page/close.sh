#!/usr/bin/env bash
# Stops the viewer of STATE and, only when that is safe, the alameen-current stack. --wipe also deletes its database volume.
# The stack is shared by every viewer, so it goes down only when STATE is the default folder and no other viewer
# (a test one on another port, say) is still running. Any other viewer stops just itself. Notes and the worktree stay.
# Also what the viewer's idle stop runs.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ALAMEEN="${ALAMEEN:-$HOME/Personal/alameen}"
WT="$ALAMEEN/.claude/worktrees/current"
DEFAULT_STATE="$HOME/.claude/orchestrate/alameen/current"
STATE="${STATE:-$DEFAULT_STATE}"
PIDF="$STATE/run/viewer.pid"
own=""
if [ -f "$PIDF" ]; then
  read -r pid start <"$PIDF" || true
  if [ -n "${pid:-}" ] && [ "$(awk '{print $22}' "/proc/$pid/stat" 2>/dev/null)" = "$start" ] \
     && tr '\0' ' ' <"/proc/$pid/cmdline" | grep -q "server.mjs"; then
    own="$pid"
    kill "$pid" && echo "viewer stopped"
  fi
  rm -f "$PIDF"
fi
if [ "$(realpath -m "$STATE")" != "$(realpath -m "$DEFAULT_STATE")" ]; then
  echo "STATE is not the default folder: left the stack running"; exit 0
fi
for cmd in /proc/[0-9]*/cmdline; do
  pid="${cmd#/proc/}"; pid="${pid%/cmdline}"
  [ "$pid" = "$own" ] && continue
  if tr '\0' ' ' <"$cmd" 2>/dev/null | grep -q "node .*$HERE/server.mjs"; then
    echo "another viewer (pid $pid) is running: left the stack running"; exit 0
  fi
done
if [ -f "$WT/alameen/dev/.env" ]; then
  grep -q '^COMPOSE_PROJECT_NAME=alameen-current$' "$WT/alameen/dev/.env" || { echo "FAIL: $WT is not the current-build stack" >&2; exit 1; }
  "$WT/alameen/dev/down.sh" ${1:+"$1"}
fi
