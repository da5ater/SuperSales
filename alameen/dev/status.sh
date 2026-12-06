#!/usr/bin/env bash
# What runs, and the measured memory: RSS of each host process tree plus docker stats, and a total.
# Pass --json for one machine-readable line (used by the verify skill).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
JSON=false; [ "${1:-}" = "--json" ] && JSON=true

rows=(); total_kb=0
for s in server worker front; do
  if is_running "$s"; then
    pid="$(our_pid "$s")"; kb=0
    for p in $(tree_pids "$pid"); do
      r="$(awk '/^VmRSS:/ {print $2}' "/proc/$p/status" 2>/dev/null || true)"; kb=$((kb + ${r:-0}))
    done
    rows+=("$s|up|$((kb / 1024))"); total_kb=$((total_kb + kb))
  else rows+=("$s|down|0"); fi
done
containers=()
while IFS='|' read -r name mem; do
  [ -n "$name" ] || continue
  num="${mem%% *}"; mib="$(awk -v v="$num" 'BEGIN{ if (v ~ /GiB$/) {sub(/GiB/,"",v); print v*1024} else if (v ~ /MiB$/) {sub(/MiB/,"",v); print v} else if (v ~ /KiB$/) {sub(/KiB/,"",v); print v/1024} else print 0 }')"
  containers+=("$name|$mib"); total_kb=$((total_kb + ${mib%.*} * 1024))
done < <(dc ps -q 2>/dev/null | xargs -r docker stats --no-stream --format '{{.Name}}|{{.MemUsage}}' 2>/dev/null)

# Builds made from other sources than the ones on disk now (the running code is not what is in the tree).
stale=(); stale_build server "$SERVER_OUT" && stale+=(server); stale_build front "$FRONT_OUT" && stale+=(front)

if $JSON; then
  printf '{"total_mib":%d,"stale":[' $((total_kb / 1024))
  sep=""; for n in ${stale[@]+"${stale[@]}"}; do printf '%s"%s"' "$sep" "$n"; sep=","; done
  printf '],"processes":{'
  sep=""; for r in "${rows[@]}"; do IFS='|' read -r n st m <<<"$r"; printf '%s"%s":%s' "$sep" "$n" "$m"; sep=","; done
  printf '},"containers":{'
  sep=""; for r in ${containers[@]+"${containers[@]}"}; do IFS='|' read -r n m <<<"$r"; printf '%s"%s":%s' "$sep" "$n" "${m%.*}"; sep=","; done
  printf '}}\n'; exit 0
fi

echo "Project $COMPOSE_PROJECT_NAME  (ports server $SERVER_PORT, front $FRONT_PORT, pg $PG_PORT, redis $REDIS_PORT)"
printf '%-10s %-5s %s\n' PROCESS STATE 'RSS (MiB, whole process tree)'
for r in "${rows[@]}"; do IFS='|' read -r n st m <<<"$r"; printf '%-10s %-5s %s\n' "$n" "$st" "$m"; done
echo
echo "CONTAINERS (docker stats --no-stream)"
dc ps -q 2>/dev/null | xargs -r docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' || true
echo
[ ${#stale[@]} -eq 0 ] || echo "STALE BUILD: ${stale[*]} (sources changed since the build; run alameen/dev/up.sh)"
echo "TOTAL: $((total_kb / 1024)) MiB (host process RSS + container usage)"
