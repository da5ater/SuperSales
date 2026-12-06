#!/usr/bin/env bash
# Bring up the Al-Amin dev stack: Postgres + Redis (docker), then Twenty's server, worker and front
# as host processes. Idempotent: a second run with everything up changes nothing; a run after
# down.sh keeps the data (named volume). Flags: --rebuild forces server and front builds.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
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
cp "$FRONT_DIR/.env.example" "$FRONT_DIR/.env"
set_env "$FRONT_DIR/.env" REACT_APP_SERVER_BASE_URL "$SERVER_URL"
set_env "$FRONT_DIR/.env" REACT_APP_PORT "$FRONT_PORT"

# 3. Builds, skipped when the sources are unchanged since the last build -----
src_stamp() {
  { git -C "$REPO_ROOT" rev-parse HEAD
    git -C "$REPO_ROOT" diff HEAD -- packages
    git -C "$REPO_ROOT" ls-files -o --exclude-standard packages; } | sha1sum | cut -d' ' -f1
}
build_if_stale() { # name output-file nx-target
  local stamp; stamp="$(src_stamp)"
  if ! $REBUILD && [ -f "$2" ] && [ "$(cat "$RUN_DIR/$1.stamp" 2>/dev/null)" = "$stamp" ]; then
    log "$1 build is current"; return
  fi
  log "building $1 (first build takes minutes)"
  (cd "$REPO_ROOT" && npx nx build "$3" --skip-nx-cache >"$RUN_DIR/build-$1.log" 2>&1) \
    || { tail -n 30 "$RUN_DIR/build-$1.log" >&2; die "$1 build failed (log: $RUN_DIR/build-$1.log)"; }
  echo "$stamp" > "$RUN_DIR/$1.stamp"
}
node_run() { # node entry run in $SERVER_DIR with the server env
  (cd "$SERVER_DIR" && node "$@")
}
if ! is_running server; then build_if_stale server "$SERVER_DIR/dist/main.js" twenty-server; fi
if ! is_running front; then build_if_stale front "$FRONT_DIR/build/index.html" twenty-front; fi

# 4. Database: schema, migrations and Twenty's dev seed on first run -----------
if ! is_running server; then
  workspaces="$(dc exec -T db psql -U postgres -d default -tAc 'select count(*) from core.workspace' 2>/dev/null || echo 0)"
  if [ "${workspaces:-0}" -eq 0 ]; then
    log "first run: creating schema and seeding the dev workspace"
    node_run dist/database/scripts/setup-db.js >"$RUN_DIR/db-init.log" 2>&1
    node_run dist/command/command.js run-instance-commands --force --include-slow >>"$RUN_DIR/db-init.log" 2>&1
    node_run dist/command/command.js cache:flush >>"$RUN_DIR/db-init.log" 2>&1
    node_run dist/command/command.js workspace:seed:dev >>"$RUN_DIR/db-init.log" 2>&1 \
      || { tail -n 30 "$RUN_DIR/db-init.log" >&2; die "database init failed (log: $RUN_DIR/db-init.log)"; }
  else
    log "database already seeded ($workspaces workspace(s)); applying pending migrations"
    node_run dist/command/command.js run-instance-commands --force >"$RUN_DIR/db-migrate.log" 2>&1 \
      || { tail -n 30 "$RUN_DIR/db-migrate.log" >&2; die "migrations failed (log: $RUN_DIR/db-migrate.log)"; }
  fi
fi

# 5. Processes ---------------------------------------------------------------
start_service() { # name cwd command...
  local name="$1" cwd="$2"; shift 2
  if is_running "$name"; then log "$name already running (pid $(cat "$(pidfile "$name")"))"; return; fi
  cd "$cwd"
  setsid nohup "$@" >"$RUN_DIR/$name.log" 2>&1 &
  echo $! >"$(pidfile "$name")"
  cd "$DEV_DIR"
}
start_service server "$SERVER_DIR" node dist/main.js
start_service worker "$SERVER_DIR" node dist/queue-worker/queue-worker.js
start_service front "$REPO_ROOT" node "$DEV_DIR/serve-front.mjs" "$FRONT_DIR/build" "$FRONT_PORT" "$SERVER_URL"

wait_http "server" "$SERVER_URL/healthz"
wait_http "front" "$FRONT_URL/"
sleep 2; is_running worker || { tail -n 30 "$RUN_DIR/worker.log" >&2; die "worker exited (log: $RUN_DIR/worker.log)"; }
log "worker running (pid $(cat "$(pidfile worker)"))"

cat <<MSG

Al-Amin dev stack is up in $((SECONDS - START))s
  front   $FRONT_URL
  server  $SERVER_URL   (GraphQL $SERVER_URL/graphql)
  login   tim@apple.dev / tim@apple.dev   (workspace Apple, seeded by Twenty)
  logs    $RUN_DIR/*.log
  stop    alameen/dev/down.sh    (--wipe also deletes the database volume)
MSG
