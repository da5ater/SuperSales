DEV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DEV_DIR/../.." && pwd)"
RUN_DIR="$DEV_DIR/.run"
SERVER_DIR="$REPO_ROOT/packages/twenty-server"
# Where Twenty's own commands run: it reads its .env from the working directory.
SERVER_CWD="$SERVER_DIR"
FRONT_DIR="$REPO_ROOT/packages/twenty-front"
# The logins of the two workspaces. alameen/server/deploy.sh passes a box's own file (same shape, its own passwords).
ACCOUNTS="${ALAMEEN_ACCOUNTS:-$DEV_DIR/accounts.json}"

# Let nested Nx commands find Yarn even on an image with only Corepack.
export PATH="$HOME/.local/bin:$PATH"
command -v yarn >/dev/null || export PATH="$DEV_DIR/bin:$PATH"
export TMPDIR="${ALAMEEN_TMPDIR:-$HOME/.cache/alameen-tmp}"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

ensure_dirs() { mkdir -p "$TMPDIR" "$RUN_DIR"; }

# A fresh stack fails some first calls in two ways that pass a minute later: the dev API key's limit of 100
# requests a minute ("Limit reached", LIMIT_REACHED) and a just-minted key not accepted yet (INVALID_AUTH_CONTEXT).
# retry_transient <what> <stderr file> <command...> runs the command with its stderr in the file and, only on one of
# those two, waits once and runs it again; any other failure returns at once. stdout passes through untouched.
retry_transient() {
  local what="$1" err="$2" wait reason; shift 2
  "$@" 2>"$err" && return 0
  if grep -q 'Limit reached (\|LIMIT_REACHED' "$err"; then wait=65; reason="hit the API's requests-a-minute limit"
  elif grep -q 'INVALID_AUTH_CONTEXT\|Invalid auth context' "$err"; then wait=30; reason="got Invalid auth context (a new key not accepted yet)"
  else return 1; fi
  log "$what $reason; waiting ${wait}s, then trying once more" >&2
  sleep "$wait"
  "$@" 2>"$err"
}

create_env() {
  [ -f "$DEV_DIR/.env" ] && return 0
  local secret; secret="$(openssl rand -hex 24)" || die "openssl is required to generate APP_SECRET"
  [ -n "$secret" ] || die "openssl returned an empty APP_SECRET"
  cp "$DEV_DIR/.env.example" "$DEV_DIR/.env"
  sed -i "s|^APP_SECRET=.*|APP_SECRET=$secret|" "$DEV_DIR/.env"
  log "created alameen/dev/.env (edit ports there for another worktree slot)"
}

# ALAMEEN_BACKEND=native: the desktop shell's own Postgres and Valkey instead of docker (packages/alameen-desktop).
# ALAMEEN_ENV_FILE then names the shell's env file: the four ports, APP_SECRET, PG_PASSWORD, RUN_DIR (this
# script family's state, per data dir), SERVER_CWD and REDIS_CLI (redis-cli or valkey-cli). Unset, everything
# below runs exactly as with docker.
native() { [ "${ALAMEEN_BACKEND:-docker}" = native ]; }

load_env() {
  if native; then
    [ -f "${ALAMEEN_ENV_FILE:-}" ] || die "ALAMEEN_BACKEND=native needs ALAMEEN_ENV_FILE (got '${ALAMEEN_ENV_FILE:-}')"
    set -a; . "$ALAMEEN_ENV_FILE"; set +a
    [ -n "${PG_PASSWORD:-}" ] && [ -n "${RUN_DIR:-}" ] && [ -n "${SERVER_CWD:-}" ] && [ -x "${REDIS_CLI:-}" ] || die "$ALAMEEN_ENV_FILE lacks PG_PASSWORD, RUN_DIR, SERVER_CWD or an executable REDIS_CLI"
    case "${APP_SECRET:-}" in "") die "APP_SECRET in $ALAMEEN_ENV_FILE is empty";; esac
    return 0
  fi
  [ -f "$DEV_DIR/.env" ] || die "alameen/dev/.env is missing: run alameen/dev/up.sh"
  set -a; . "$DEV_DIR/.env"; set +a
  case "$COMPOSE_PROJECT_NAME" in alameen-*) ;; *) die "COMPOSE_PROJECT_NAME must start with alameen-";; esac
  case "${APP_SECRET:-}" in ""|replace_me_on_first_up) die "APP_SECRET in alameen/dev/.env is empty or still the placeholder: delete the file and rerun up.sh";; esac
  export COMPOSE_FILE="$DEV_DIR/docker-compose.yml"
}

dc() { docker compose --project-directory "$DEV_DIR" "$@"; }

# One query on the database `default`, tuples only. </dev/null: docker exec reads stdin, which would eat the
# rest of a "while read" loop that calls it.
dev_sql() {
  if native; then
    PGPASSWORD="$PG_PASSWORD" psql -h 127.0.0.1 -p "$PG_PORT" -U postgres -d default -v ON_ERROR_STOP=1 -qtAc "$1" </dev/null
  else
    dc exec -T db psql -U postgres -d default -v ON_ERROR_STOP=1 -qtAc "$1" </dev/null
  fi
}
dev_redis() {
  if native; then "$REDIS_CLI" -h 127.0.0.1 -p "$REDIS_PORT" "$@" </dev/null; else dc exec -T redis redis-cli "$@"; fi
}

# Runs one of Twenty's CLI commands (dist/command/command.js). TWENTY_COMMAND, set in a native env file by
# alameen/server/deploy.sh, names a program that runs it inside the box's server container instead.
twenty_command() {
  if [ -n "${TWENTY_COMMAND:-}" ]; then "$TWENTY_COMMAND" "$@"; else (cd "$SERVER_CWD" && node dist/command/command.js "$@"); fi
}

# The id of a dev workspace, "ours" (عقارات الأمين) or "test" (the hidden one verify's boundary step reads),
# found by its owner's login in accounts.json; nothing when it does not exist. Read-only.
dev_workspace_id() {
  local email; email="$(node -p "require('$ACCOUNTS')['$1'].owner.email")" || return 1
  dev_sql "select uw.\"workspaceId\" from core.\"userWorkspace\" uw
    join core.\"user\" u on u.id = uw.\"userId\" where u.email = '$email' and uw.\"deletedAt\" is null
    order by uw.\"createdAt\" limit 1"
}

# The id of a live API key of a workspace that has a role there, or nothing.
# Read-only: workspace-key.sh creates one when there is none.
workspace_key_id() {
  dev_sql "select k.id from core.\"apiKey\" k
    join core.\"roleTarget\" rt on rt.\"apiKeyId\" = k.id and rt.\"workspaceId\" = k.\"workspaceId\"
    where k.\"workspaceId\" = '$1' and k.\"revokedAt\" is null and k.\"expiresAt\" > now() order by k.\"createdAt\" limit 1"
}

# Process helpers. Each service runs in its own session (setsid), so its pid is its group id.
# A pid file holds "<pid> <start time>" (field 22 of /proc/<pid>/stat). A process only counts as ours
# when pid, start time and command line all match what we recorded; anything else is a reused pid.
pidfile() { echo "$RUN_DIR/$1.pid"; }
svc_marker() {
  case "$1" in
    server) echo "dist/main.js";;
    worker) echo "dist/queue-worker/queue-worker.js";;
    front) echo "serve-front.mjs";;
    *) die "unknown service $1";;
  esac
}
proc_start() {
  local stat; stat="$(cat "/proc/$1/stat" 2>/dev/null)" || return 1
  stat="${stat##*) }" # drop "pid (comm) " so a comm with spaces cannot shift the fields
  set -- $stat; echo "${20}" # field 22 overall is the 20th after "pid (comm)"
}
proc_pgid() { local stat; stat="$(cat "/proc/$1/stat" 2>/dev/null)" || return 1; stat="${stat##*) }"; set -- $stat; echo "$3"; }
cmdline_has() { tr '\0' ' ' <"/proc/$1/cmdline" 2>/dev/null | grep -qF -- "$2"; }
record_pid() { echo "$2 $(proc_start "$2")" >"$(pidfile "$1")"; }

our_pid() {
  local f pid start; f="$(pidfile "$1")"
  [ -f "$f" ] || return 1
  read -r pid start <"$f" || true
  if [ -n "${pid:-}" ] && [ -n "${start:-}" ] && [ "$(proc_start "$pid" 2>/dev/null || true)" = "$start" ] \
     && cmdline_has "$pid" "$(svc_marker "$1")"; then
    echo "$pid"; return 0
  fi
  rm -f "$f"; return 1
}
is_running() { our_pid "$1" >/dev/null; }

stop_service() {
  local pid; pid="$(our_pid "$1")" || return 0
  if [ "$(proc_pgid "$pid")" = "$pid" ]; then kill -TERM -- "-$pid" 2>/dev/null || true; else kill -TERM "$pid" 2>/dev/null || true; fi
  for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
  if kill -0 "$pid" 2>/dev/null && is_running "$1"; then
    if [ "$(proc_pgid "$pid")" = "$pid" ]; then kill -KILL -- "-$pid" 2>/dev/null || true; else kill -KILL "$pid" 2>/dev/null || true; fi
  fi
  rm -f "$(pidfile "$1")"
}

# Source stamp of one build: everything the build reads, and nothing that depends on where the worktree lives.
#  - the tree of packages/, tracked changes and the contents of untracked files, leaving out the sibling app that
#    build does not use (front never reads server, server never reads front) and packages/twenty-apps, which
#    neither build reads (no nx project there, none in either build's dependency graph). Our alameen app lives
#    there and ships through alameen/dev/app.sh, not through these builds. packages/alameen-desktop is left out
#    for the same reason: a standalone package (its own package.json and yarn.lock), in no nx graph.
#  - the root files that decide what gets installed and how nx and tsc build: package.json, yarn.lock, nx.json,
#    tsconfig.base.json, .yarnrc.yml, .nvmrc and .yarn/patches.
#  - the node major version and CPU architecture (major only: CI, cloud sessions and laptops run different 24.x
#    patches, and the shared builds from CI must match all of them).
#  - for the front, the active lines of packages/twenty-front/.env without REACT_APP_PORT and REACT_APP_SERVER_BASE_URL
#    (up.sh's set_env can glue REACT_APP_PORT onto the example's last comment line, so comments are left out too): vite exposes
#    REACT_APP_* only through import.meta.env, which no source reads (the server URL arrives at run time through
#    serve-front.mjs), so a port block does not change the build; VITE_BUILD_SOURCEMAP and IS_DEBUG_MODE do.
# The shared build cache (build-cache.sh) keys on this: equal stamps must mean equal build output.
src_stamp() {
  local skip="twenty-front"; [ "$1" = front ] && skip="twenty-server"
  local spec=(packages ":(exclude)packages/$skip" ":(exclude)packages/twenty-apps" ":(exclude)packages/alameen-desktop")
  { git -C "$REPO_ROOT" ls-tree HEAD packages/ | grep -Ev "[[:space:]]packages/($skip|twenty-apps|alameen-desktop)$"
    git -C "$REPO_ROOT" diff HEAD -- "${spec[@]}"
    git -C "$REPO_ROOT" ls-files -o --exclude-standard -z -- "${spec[@]}" | (cd "$REPO_ROOT" && xargs -0 -r sha1sum)
    (cd "$REPO_ROOT" && for f in package.json yarn.lock nx.json tsconfig.base.json .yarnrc.yml .nvmrc .yarn/patches/*; do
      [ -f "$f" ] && sha1sum "$f"; done)
    echo "node $(node -v | cut -d. -f1) $(uname -m)"
    if [ "$1" = front ]; then grep -E '^[A-Z_]+=' "$FRONT_DIR/.env" 2>/dev/null | grep -Ev '^REACT_APP_(PORT|SERVER_BASE_URL)=' || true; fi; } | sha1sum | cut -d' ' -f1
}
stale_build() {
  [ -f "$2" ] && [ "$(cat "$RUN_DIR/$1.stamp" 2>/dev/null)" = "$(src_stamp "$1")" ] && return 1
  return 0
}
SERVER_OUT="$SERVER_DIR/dist/main.js"
FRONT_OUT="$FRONT_DIR/build/index.html"

tree_pids() {
  local p="$1"
  echo "$p"
  for c in $(pgrep -P "$p" 2>/dev/null); do tree_pids "$c"; done
}

. "$DEV_DIR/build-cache.sh"
