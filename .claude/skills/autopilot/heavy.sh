#!/usr/bin/env bash
# heavy <cmd> [args...]: run a job that loads the whole machine (install, image
# build, full verify, Playwright, full typecheck or test suite) under one
# machine-wide lock. Children never inherit the lock, so a daemon the command
# starts cannot hold it after the command exits.
#   HEAVY_LOCK  lock file      (default ~/.cache/autopilot/heavy.lock)
#   HEAVY_WAIT  seconds to wait for the lock before giving up (default 1800)
#   HEAVY_LOG   one line per run: start, waited s, ran s, exit, cwd, command
set -u
LOCK=${HEAVY_LOCK:-$HOME/.cache/autopilot/heavy.lock}
WAIT=${HEAVY_WAIT:-1800}
LOG=${HEAVY_LOG:-$HOME/.cache/autopilot/heavy.log}
mkdir -p "$(dirname "$LOCK")" "$(dirname "$LOG")"
[ $# -gt 0 ] || { echo "usage: heavy <cmd> [args...]" >&2; exit 64; }

t0=$(date +%s)
exec 9>>"$LOCK"
if ! flock -w "$WAIT" 9; then
  echo "heavy: lock still busy after ${WAIT}s; held by: $(cat "$LOCK.holder" 2>/dev/null || echo unknown)" >&2
  exit 75
fi
t1=$(date +%s)
echo "pid=$$ since=$(date -Is) cwd=$PWD cmd=$*" > "$LOCK.holder"
"$@" 9>&-
rc=$?
t2=$(date +%s)
: > "$LOCK.holder"
printf '%s\twaited=%ss\tran=%ss\texit=%s\t%s\t%s\n' "$(date -Is -d @"$t0")" $((t1-t0)) $((t2-t1)) "$rc" "$PWD" "$*" >> "$LOG"
[ $((t1-t0)) -ge 60 ] && echo "heavy: waited $((t1-t0))s for the lock" >&2
exit $rc
