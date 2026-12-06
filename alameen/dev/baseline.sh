#!/usr/bin/env bash
# Measure the numbers later changes are compared against. Takes about 4 minutes and restarts the stack:
#  1. cold start: down.sh (data kept, builds current), then the wall time of up.sh until it prints "is up"
#  2. idle RAM: 60 s with nothing driving the stack, then status.sh --json (host process RSS + docker stats)
#  3. p95 load times: 25 loads each of the People list and one person record, headless Playwright
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
ensure_dirs
LOADS="${1:-25}"

"$DEV_DIR/down.sh" >/dev/null 2>&1
t0=$(date +%s.%N)
"$DEV_DIR/up.sh" >"$RUN_DIR/baseline-up.log" 2>&1 || { tail -n 20 "$RUN_DIR/baseline-up.log" >&2; die "up.sh failed"; }
cold=$(awk -v a="$t0" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}')
grep -q "server build is current" "$RUN_DIR/baseline-up.log" && grep -q "front build is current" "$RUN_DIR/baseline-up.log" \
  || die "a build ran during the cold start: rerun baseline.sh so builds are current"

log "idle for 60 s before measuring RAM"; sleep 60
ram="$("$DEV_DIR/status.sh" --json)"

log "timing $LOADS loads each of People list and a person record"
loads="$(cd "$REPO_ROOT" && node .claude/skills/verify/loads.mjs "$LOADS")"

echo "cold_start_seconds=$cold"
echo "idle_ram=$ram"
echo "loads=$loads"
