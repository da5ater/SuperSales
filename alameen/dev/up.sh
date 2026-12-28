#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
ensure_dirs
create_env
load_env
START=$SECONDS
REBUILD=false; [ "${1:-}" = "--rebuild" ] && REBUILD=true

wait_http() {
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

set_env() {
  if grep -q "^$2=" "$1"; then sed -i "s|^$2=.*|$2=$3|" "$1"; else echo "$2=$3" >> "$1"; fi
}

log "starting postgres + redis (project $COMPOSE_PROJECT_NAME)"
dc up -d --wait --quiet-pull >"$RUN_DIR/compose.log" 2>&1 || { cat "$RUN_DIR/compose.log" >&2; die "docker compose up failed"; }

dc exec -T db psql -U postgres -d default -qc 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements' >>"$RUN_DIR/compose.log" 2>&1 \
  || die "could not enable pg_stat_statements (log: $RUN_DIR/compose.log)"

SERVER_URL="http://localhost:$SERVER_PORT"
FRONT_URL="http://localhost:$FRONT_PORT"
cp "$SERVER_DIR/.env.example" "$SERVER_DIR/.env"
set_env "$SERVER_DIR/.env" PG_DATABASE_URL "postgres://postgres:postgres@localhost:$PG_PORT/default"
set_env "$SERVER_DIR/.env" REDIS_URL "redis://localhost:$REDIS_PORT"
set_env "$SERVER_DIR/.env" APP_SECRET "$APP_SECRET"
set_env "$SERVER_DIR/.env" NODE_PORT "$SERVER_PORT"
set_env "$SERVER_DIR/.env" SERVER_URL "$SERVER_URL"
set_env "$SERVER_DIR/.env" FRONTEND_URL "$FRONT_URL"
for flag in MESSAGING_PROVIDER_GMAIL_ENABLED MESSAGING_PROVIDER_MICROSOFT_ENABLED CALENDAR_PROVIDER_GOOGLE_ENABLED \
            CALENDAR_PROVIDER_MICROSOFT_ENABLED IS_IMAP_SMTP_CALDAV_ENABLED IS_BILLING_ENABLED IS_MULTIWORKSPACE_ENABLED; do
  set_env "$SERVER_DIR/.env" "$flag" false
done
# Twenty's sign-in prefill fills tim@apple.dev, its dev seed's login (useSignInUpForm.ts), which this stack does
# not have. The sign-in link printed below prefills our login's email instead (?email=).
set_env "$SERVER_DIR/.env" SIGN_IN_PREFILLED false
cp "$FRONT_DIR/.env.example" "$FRONT_DIR/.env"
set_env "$FRONT_DIR/.env" REACT_APP_SERVER_BASE_URL "$SERVER_URL"
set_env "$FRONT_DIR/.env" REACT_APP_PORT "$FRONT_PORT"

node_run() {
  (cd "$SERVER_DIR" && node "$@")
}
build() {
  local stamp; stamp="$(src_stamp "$1")"
  if ! $REBUILD && cache_restore "$1" "$stamp"; then
    log "reused $1 build $stamp"
    return 0
  fi
  log "building $1 (first build takes minutes)"
  (cd "$REPO_ROOT" && npx nx build "$2" --skip-nx-cache >"$RUN_DIR/build-$1.log" 2>&1) \
    || { tail -n 30 "$RUN_DIR/build-$1.log" >&2; die "$1 build failed (log: $RUN_DIR/build-$1.log)"; }
  cache_store "$1" "$2" "$stamp" "$([ "$1" = server ] && echo "$SERVER_OUT" || echo "$FRONT_OUT")"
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

# Both targets install shared dependencies. Check the final pair before serving.
for target in server front; do
  stale_build "$target" && die "missing or changed $target outputs after setup"
done

psql_count() { dc exec -T db psql -U postgres -d default -tAc "$1" 2>/dev/null || echo 0; }
init_step() {
  local logf="$1" what="$2"; shift 2
  node_run "$@" >>"$logf" 2>&1 || { tail -n 30 "$logf" >&2; die "$what failed (log: $logf)"; }
}
if ! is_running server; then
  workspaces="$(psql_count 'select count(*) from core.workspace')"
  if [ "${workspaces:-0}" -eq 0 ]; then
    # No Twenty dev seed: the workspaces are made the way a new server's first sign-up makes one (create-workspaces.cjs).
    log "first run: creating the schema, then the workspaces $(node -p "require('$DEV_DIR/accounts.json').ours.workspace") and a hidden test one through Twenty's sign-up"
    : >"$RUN_DIR/db-init.log"
    init_step "$RUN_DIR/db-init.log" "schema setup" dist/database/scripts/setup-db.js
    init_step "$RUN_DIR/db-init.log" "instance commands" dist/command/command.js run-instance-commands --force --include-slow
    init_step "$RUN_DIR/db-init.log" "cache flush" dist/command/command.js cache:flush
    init_step "$RUN_DIR/db-init.log" "workspace sign-up" "$DEV_DIR/create-workspaces.cjs"
  else
    log "database already set up ($workspaces workspace(s)); applying pending migrations"
    : >"$RUN_DIR/db-migrate.log"
    init_step "$RUN_DIR/db-migrate.log" "migrations" dist/command/command.js run-instance-commands --force
  fi
  # Exactly our two workspaces, both active, ours the newest (single-workspace Twenty signs everyone into the
  # newest). A half-made first run would otherwise make later runs skip creating them; a database from before
  # (Twenty's dev seed: Apple, YCombinator) fails here too.
  ours="$(dev_workspace_id ours)"; test="$(dev_workspace_id test)"
  shape="$(psql_count "select count(*) || ' ' || count(*) filter (where \"activationStatus\" = 'ACTIVE' and id in ('${ours:-none}', '${test:-none}'))
    || ' ' || coalesce((select id::text from core.workspace order by \"createdAt\" desc limit 1) = '${ours:-none}', false) from core.workspace")"
  if [ "$shape" != "2 2 true" ]; then
    tail -n 30 "$RUN_DIR/db-init.log" >&2 2>/dev/null || true
    die "the database is not the dev stack's (workspaces, active ones of ours, ours newest: $shape; want 2 2 true). Run alameen/dev/down.sh --wipe, then up.sh"
  fi
fi

start_service() {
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

# Cron-triggered logic functions (the alameen jobs) only fire once Twenty's per-minute CronTriggerCronJob is
# scheduled in Redis. A new database never schedules it. Only this one cron, not cron:register:all, which would
# also start the messaging, calendar and workflow crons this stack does not use. The scheduler is an upsert.
if [ -z "$(dc exec -T redis redis-cli exists bull:cron-queue:repeat:CronTriggerCronJob | grep -x 1)" ]; then
  log "scheduling Twenty's logic-function cron trigger"
  init_step "$RUN_DIR/cron.log" "cron trigger scheduling" dist/command/command.js cron:trigger:start-cron-trigger
else
  log "logic-function cron trigger already scheduled"
fi

# The alameen app (Property, Sighting, Listing, Area): publish it when its version went up and install it on
# every workspace behind. Idempotent: with nothing new it builds, finds every workspace current, and changes nothing.
"$DEV_DIR/app.sh" || die "alameen app install failed (see above)"

# Our own sample data, Dad's login and CALL_ASSIGNEE_EMAIL. Idempotent: a rerun creates nothing.
seeded="$(ALAMEEN_TEST_LOGINS=1 retry_transient "seed.mjs" "$RUN_DIR/seed.log" node "$DEV_DIR/seed.mjs")" || { cat "$RUN_DIR/seed.log" >&2; die "seed.mjs failed (log: $RUN_DIR/seed.log)"; }
log "sample data: $seeded"

# Twenty's server admin (Settings > Admin Panel) is whoever signed up first, which is the hidden test login.
# Move it to the owner flagged serverAdmin in accounts.json and off everyone else. Idempotent.
ADMIN_EMAIL="$(node -p 'Object.values(require(process.argv[1])).flatMap(w => Object.values(w)).find(u => u && u.serverAdmin).email' "$DEV_DIR/accounts.json")"
[[ "$ADMIN_EMAIL" =~ ^[a-z0-9.@_-]+$ ]] || die "accounts.json: no serverAdmin login (got '$ADMIN_EMAIL')"
admin_shape() { psql_count "select string_agg(email, ',' order by email) from core.\"user\" where \"canAccessFullAdminPanel\" and \"canImpersonate\" and \"deletedAt\" is null"; }
if [ "$(admin_shape)" != "$ADMIN_EMAIL" ]; then
  psql_count "update core.\"user\" set \"canAccessFullAdminPanel\" = (email = '$ADMIN_EMAIL'), \"canImpersonate\" = (email = '$ADMIN_EMAIL')
    where (\"canAccessFullAdminPanel\" or \"canImpersonate\") <> (email = '$ADMIN_EMAIL') or (\"canAccessFullAdminPanel\" <> \"canImpersonate\")" >/dev/null
  [ "$(admin_shape)" = "$ADMIN_EMAIL" ] || die "could not make $ADMIN_EMAIL the server admin (admins now: $(admin_shape))"
  log "server admin: $ADMIN_EMAIL"
else
  log "server admin already $ADMIN_EMAIL"
fi

LOGIN="$(node -p 'const a = require(process.argv[1]).ours; a.owner.email + " / " + a.owner.password + "   (workspace " + a.workspace + "; Dad: " + a.dad.email + " / " + a.dad.password + ")"' "$DEV_DIR/accounts.json")"
SIGN_IN="$FRONT_URL/welcome?email=$(node -p 'encodeURIComponent(require(process.argv[1]).ours.owner.email)' "$DEV_DIR/accounts.json")"
cat <<MSG

Al-Amin dev stack is up in $((SECONDS - START))s
  front   $FRONT_URL
  server  $SERVER_URL   (GraphQL $SERVER_URL/graphql)
  login   $LOGIN
  sign in $SIGN_IN   (email filled in)
  admin   $ADMIN_EMAIL   (Settings > Admin Panel)
  logs    $RUN_DIR/*.log
  stop    alameen/dev/down.sh    (--wipe also deletes the database volume)
MSG
