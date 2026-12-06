#!/usr/bin/env bash
# Stop everything up.sh started. Data survives; --wipe also deletes the compose volumes.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
for s in front worker server; do
  if is_running "$s"; then log "stopping $s"; fi
  stop_service "$s"
done
if [ "${1:-}" = "--wipe" ]; then
  log "stopping containers and deleting volumes of $COMPOSE_PROJECT_NAME"
  dc down -v --remove-orphans
  rm -f "$RUN_DIR"/*.stamp
else
  log "stopping containers of $COMPOSE_PROJECT_NAME (volumes kept)"
  dc down --remove-orphans
fi
