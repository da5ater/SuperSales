# Shared by up.sh, down.sh, status.sh. Source it, do not run it.
DEV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DEV_DIR/../.." && pwd)"
RUN_DIR="$DEV_DIR/.run"
SERVER_DIR="$REPO_ROOT/packages/twenty-server"
FRONT_DIR="$REPO_ROOT/packages/twenty-front"

# Yarn 4 lives in ~/.local/bin on this machine; /tmp is a small RAM disk.
export PATH="$HOME/.local/bin:$PATH"
export TMPDIR="${ALAMEEN_TMPDIR:-$HOME/.cache/alameen-tmp}"
mkdir -p "$TMPDIR" "$RUN_DIR"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

load_env() {
  if [ ! -f "$DEV_DIR/.env" ]; then
    cp "$DEV_DIR/.env.example" "$DEV_DIR/.env"
    sed -i "s|^APP_SECRET=.*|APP_SECRET=$(openssl rand -hex 24)|" "$DEV_DIR/.env"
    log "created alameen/dev/.env (edit ports there for another worktree slot)"
  fi
  set -a; . "$DEV_DIR/.env"; set +a
  case "$COMPOSE_PROJECT_NAME" in alameen-*) ;; *) die "COMPOSE_PROJECT_NAME must start with alameen-";; esac
  export COMPOSE_FILE="$DEV_DIR/docker-compose.yml"
}

dc() { docker compose --project-directory "$DEV_DIR" "$@"; }

# Process helpers. Each service runs in its own session (setsid), so its pid is its group id.
pidfile() { echo "$RUN_DIR/$1.pid"; }
is_running() { local f; f="$(pidfile "$1")"; [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null; }

stop_service() {
  local f pid; f="$(pidfile "$1")"
  [ -f "$f" ] || return 0
  pid="$(cat "$f")"
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$pid" 2>/dev/null || true
  fi
  rm -f "$f"
}

# Every pid in the process tree under a root pid (including itself).
tree_pids() {
  local p="$1"
  echo "$p"
  for c in $(pgrep -P "$p" 2>/dev/null); do tree_pids "$c"; done
}
