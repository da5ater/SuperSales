#!/usr/bin/env bash
# Prints a dev API-key JWT for a workspace, creating the workspace's "dev probe key" (Admin role) the first
# time. Used where a script must act as a given workspace, e.g. verify's workspace-boundary step reads as
# YCombinator, which Twenty's dev seed gives no usable key. Dev database only. Usage: workspace-key.sh <workspaceId>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
WS="${1:?usage: workspace-key.sh <workspaceId>}"
sql() { dc exec -T db psql -U postgres -d default -v ON_ERROR_STOP=1 -qtAc "$1"; }

# Any live key of this workspace that has a role there (the dev seed gives Apple one), else our own.
key="$(sql "select k.id from core.\"apiKey\" k join core.\"roleTarget\" rt on rt.\"apiKeyId\" = k.id and rt.\"workspaceId\" = k.\"workspaceId\"
            where k.\"workspaceId\" = '$WS' and k.\"revokedAt\" is null and k.\"expiresAt\" > now() order by k.\"createdAt\" limit 1")"
if [ -z "$key" ]; then
  key="$(sql "with k as (insert into core.\"apiKey\" (name, \"expiresAt\", \"workspaceId\")
                         values ('dev probe key', now() + interval '10 years', '$WS') returning id)
              insert into core.\"roleTarget\" (\"workspaceId\", \"roleId\", \"apiKeyId\", \"universalIdentifier\", \"applicationId\")
              select w.id, r.id, k.id, k.id, w.\"workspaceCustomApplicationId\"
              from k, core.workspace w join core.role r on r.\"workspaceId\" = w.id and r.label = 'Admin'
              where w.id = '$WS' returning \"apiKeyId\"")"
  [ -n "$key" ] || die "could not create a dev key for workspace $WS (no such workspace, or no Admin role)"
  # The server caches each workspace's keys and their roles in Redis: drop those entries so it reloads them.
  stale="$(dc exec -T redis redis-cli --scan --pattern "engine:workspace:*:$WS:*" | grep -E 'api-key|role' || true)"
  [ -z "$stale" ] || dc exec -T redis redis-cli DEL $stale >/dev/null
  # The server memoizes cache reads for up to 10 s, so wait until it accepts the new key.
  token="$(node "$DEV_DIR/api-key.mjs" "$WS" "$key")"
  for _ in $(seq 1 30); do
    answer="$(curl -sS "http://localhost:$SERVER_PORT/graphql" -H "Authorization: Bearer $token" -H 'content-type: application/json' \
      -d '{"query":"{ people(first: 1) { totalCount } }"}' 2>/dev/null || true)"
    case "$answer" in *'"errors"'*|'') ;; *'"totalCount"'*) break;; esac
    sleep 1
  done
fi
node "$DEV_DIR/api-key.mjs" "$WS" "$key"
