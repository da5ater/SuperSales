#!/usr/bin/env bash
# Runs the Facebook group watcher (packages/alameen-desktop/jobs/group-watcher.mjs) against this stack as the
# workspace عقارات الأمين: the server URL from the stack's ports, the API key from workspace-key.sh. The desktop
# shell starts it once a day this way (src-tauri/src/daily.rs); run it by hand the same way. Arguments go to
# the watcher (`--login` needs no stack). Exit codes are the watcher's.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
WATCHER="$(cd "$DEV_DIR/../../packages/alameen-desktop/jobs" && pwd)/group-watcher.mjs"
if [ "${1:-}" = --login ]; then exec node "$WATCHER" "$@"; fi
load_env
WS="$(dev_workspace_id ours)"
[ -n "$WS" ] || die "no workspace عقارات الأمين: start the stack first"
ALAMEEN_API_KEY="$("$DEV_DIR/workspace-key.sh" "$WS")"
export ALAMEEN_API_KEY ALAMEEN_SERVER_URL="http://localhost:$SERVER_PORT"
exec node "$WATCHER" "$@"
