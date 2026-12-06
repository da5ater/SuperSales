#!/usr/bin/env bash
# Bring up the Al-Amin dev stack: Postgres + Redis (docker), then Twenty's server, worker and front
# as host processes. Idempotent: a second run with everything up changes nothing; a run after
# down.sh keeps the data (named volume). A build whose source stamp differs from the sources (or --rebuild)
# stops the affected services (server and worker together, front alone), rebuilds, migrates and restarts.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
ensure_dirs
create_env
load_env
START=$SECONDS
REBUILD=false; [ "${1:-}" = "--rebuild" ] && REBUILD=true

wait_http() { # name url [seconds]
  local name="$1" url="$2" max="${3:-180}"
  for _ in $(seq 1 "$max"); do
    curl -fsS -o /dev/null --max-time 3 "$url" 2>/dev/null && { log "$name answers at $url"; return 0; }
    if ! is_running "${name%% *}"; then
      tail -n 30 "$RUN_DIR/${name%% *}.log" >&2 || true
      die "$name exited before answering (log: $RUN_DIR/${name%% *}.log)"
    fi
    sleep 1
  done
  tail -n 30 "$RUN_DIR/${name%% *}.log" >&2 || true
  die "$name did not answer at $url within ${max}s"
}

set_env() { # file KEY VALUE: replace the line or append it
  if grep -q "^$2=" "$1"; then sed -i "s|^$2=.*|$2=$3|" "$1"; else echo "$2=$3" >> "$1"; fi
}

# 1. Postgres + Redis ---------------------------------------------------------
log "starting postgres + redis (project $COMPOSE_PROJECT_NAME)"
dc up -d --wait --quiet-pull >"$RUN_DIR/compose.log" 2>&1 || { cat "$RUN_DIR/compose.log" >&2; die "docker compose up failed"; }

dc exec -T db psql -U postgres -d default -qc 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements' >>"$RUN_DIR/compose.log" 2>&1 \
  || die "could not enable pg_stat_statements (log: $RUN_DIR/compose.log)"

# 2. Env files Twenty reads (both are gitignored upstream) -------------------
SERVER_URL="http://localhost:$SERVER_PORT"
FRONT_URL="http://localhost:$FRONT_PORT"
cp "$SERVER_DIR/.env.example" "$SERVER_DIR/.env"
set_env "$SERVER_DIR/.env" PG_DATABASE_URL "postgres://postgres:postgres@localhost:$PG_PORT/default"
set_env "$SERVER_DIR/.env" REDIS_URL "redis://localhost:$REDIS_PORT"
set_env "$SERVER_DIR/.env" APP_SECRET "$APP_SECRET"
set_env "$SERVER_DIR/.env" NODE_PORT "$SERVER_PORT"
set_env "$SERVER_DIR/.env" SERVER_URL "$SERVER_URL"
set_env "$SERVER_DIR/.env" FRONTEND_URL "$FRONT_URL"
# Trim by config: no mail/calendar sync, billing or multi-workspace in this single-tenant stack.
for flag in MESSAGING_PROVIDER_GMAIL_ENABLED MESSAGING_PROVIDER_MICROSOFT_ENABLED CALENDAR_PROVIDER_GOOGLE_ENABLED \
            CALENDAR_PROVIDER_MICROSOFT_ENABLED IS_IMAP_SMTP_CALDAV_ENABLED IS_BILLING_ENABLED IS_MULTIWORKSPACE_ENABLED; do
  set_env "$SERVER_DIR/.env" "$flag" false
done
cp "$FRONT_DIR/.env.example" "$FRONT_DIR/.env"
set_env "$FRONT_DIR/.env" REACT_APP_SERVER_BASE_URL "$SERVER_URL"
set_env "$FRONT_DIR/.env" REACT_APP_PORT "$FRONT_PORT"

# 3. Builds. A stale build (sources changed since it was made, or --rebuild) stops the services that
# run from it first, so nothing keeps serving old code. Server and worker share dist, so they go together.
node_run() { # node entry run in $SERVER_DIR with the server env
  (cd "$SERVER_DIR" && node "$@")
}
build() { # name nx-target
  log "building $1 (first build takes minutes)"
  local stamp; stamp="$(src_stamp "$1")"
  (cd "$REPO_ROOT" && npx nx build "$2" --skip-nx-cache >"$RUN_DIR/build-$1.log" 2>&1) \
    || { tail -n 30 "$RUN_DIR/build-$1.log" >&2; die "$1 build failed (log: $RUN_DIR/build-$1.log)"; }
  echo "$stamp" > "$RUN_DIR/$1.stamp"
}
if $REBUILD || stale_build server "$SERVER_OUT"; then
  is_running server && log "server build is stale: stopping server and worker"
  stop_service server; stop_service worker
  build server twenty-server
else
  log "server build is current"
  # A worker left over without its server would run on dist we are about to touch: restart them together.
  is_running server || stop_service worker
fi
# Config is read at process start, so a changed env file or compose file also restarts what runs from it.
cfg_hash() { cat "$@" 2>/dev/null | sha1sum | cut -d' ' -f1; }
SERVER_CFG="$(cfg_hash "$SERVER_DIR/.env" "$DEV_DIR/.env" "$DEV_DIR/docker-compose.yml")"
FRONT_CFG="$(cfg_hash "$FRONT_DIR/.env" "$DEV_DIR/.env")"
for pair in "server:$SERVER_CFG" "worker:$SERVER_CFG" "front:$FRONT_CFG"; do
  svc="${pair%%:*}"
  if is_running "$svc" && [ "$(cat "$RUN_DIR/$svc.cfg" 2>/dev/null)" != "${pair#*:}" ]; then
    log "$svc config changed: restarting it"
    if [ "$svc" = front ]; then stop_service front; else stop_service server; stop_service worker; fi
  fi
done
if $REBUILD || stale_build front "$FRONT_OUT"; then
  is_running front && log "front build is stale: stopping front"
  stop_service front
  build front twenty-front
else
  log "front build is current"
fi

# 4. Database: schema, migrations and Twenty's dev seed on first run -----------
psql_count() { dc exec -T db psql -U postgres -d default -tAc "$1" 2>/dev/null || echo 0; }
init_step() { # logfile description command...  (Twenty's commands can exit 0 after failing; the seed check below covers that)
  local logf="$1" what="$2"; shift 2
  node_run "$@" >>"$logf" 2>&1 || { tail -n 30 "$logf" >&2; die "$what failed (log: $logf)"; }
}
if ! is_running server; then
  workspaces="$(psql_count 'select count(*) from core.workspace')"
  if [ "${workspaces:-0}" -eq 0 ]; then
    log "first run: creating schema and seeding the dev workspace"
    : >"$RUN_DIR/db-init.log"
    init_step "$RUN_DIR/db-init.log" "schema setup" dist/database/scripts/setup-db.js
    init_step "$RUN_DIR/db-init.log" "instance commands" dist/command/command.js run-instance-commands --force --include-slow
    init_step "$RUN_DIR/db-init.log" "cache flush" dist/command/command.js cache:flush
    init_step "$RUN_DIR/db-init.log" "dev seed" dist/command/command.js workspace:seed:dev
  else
    log "database already seeded ($workspaces workspace(s)); applying pending migrations"
    : >"$RUN_DIR/db-migrate.log"
    init_step "$RUN_DIR/db-migrate.log" "migrations" dist/command/command.js run-instance-commands --force
  fi
  # workspace:seed:dev can exit 0 after a partial failure, and a half-written Apple workspace would make later runs skip seeding.
  apple="$(psql_count "select count(*) from core.workspace where \"displayName\" = 'Apple'")"
  tim="$(psql_count "select count(*) from core.\"user\" where email = 'tim@apple.dev'")"
  if [ "${apple:-0}" -ne 1 ] || [ "${tim:-0}" -ne 1 ]; then
    tail -n 30 "$RUN_DIR/db-init.log" >&2 2>/dev/null || true
    die "seed incomplete (Apple workspace: ${apple:-0}, tim@apple.dev: ${tim:-0}). Run alameen/dev/down.sh --wipe, then up.sh"
  fi
fi

# 5. Processes ---------------------------------------------------------------
start_service() { # name cwd command...
  local name="$1" cwd="$2"; shift 2
  if is_running "$name"; then log "$name already running (pid $(our_pid "$name"))"; return; fi
  cd "$cwd"
  setsid nohup "$@" >"$RUN_DIR/$name.log" 2>&1 &
  local pid=$!
  cd "$DEV_DIR"
  # Record identity only once the exec of setsid/nohup into node has happened, so the command line is ours.
  for _ in $(seq 1 50); do cmdline_has "$pid" "$(svc_marker "$name")" && break; sleep 0.1; done
  cmdline_has "$pid" "$(svc_marker "$name")" || die "$name did not start (log: $RUN_DIR/$name.log)"
  record_pid "$name" "$pid"
  case "$name" in front) echo "$FRONT_CFG";; *) echo "$SERVER_CFG";; esac >"$RUN_DIR/$name.cfg"
}
start_service server "$SERVER_DIR" node --max-old-space-size="${SERVER_HEAP_MB:-1024}" dist/main.js
start_service worker "$SERVER_DIR" node --max-old-space-size="${WORKER_HEAP_MB:-768}" dist/queue-worker/queue-worker.js
start_service front "$REPO_ROOT" node "$DEV_DIR/serve-front.mjs" "$FRONT_DIR/build" "$FRONT_PORT" "$SERVER_URL"

wait_http "server" "$SERVER_URL/healthz"
wait_http "front" "$FRONT_URL/"
sleep 2; is_running worker || { tail -n 30 "$RUN_DIR/worker.log" >&2; die "worker exited (log: $RUN_DIR/worker.log)"; }
log "worker running (pid $(our_pid worker))"

cat <<MSG

Al-Amin dev stack is up in $((SECONDS - START))s
  front   $FRONT_URL
  server  $SERVER_URL   (GraphQL $SERVER_URL/graphql)
  login   tim@apple.dev / tim@apple.dev   (workspace Apple, seeded by Twenty)
  logs    $RUN_DIR/*.log
  stop    alameen/dev/down.sh    (--wipe also deletes the database volume)
MSG
