#!/usr/bin/env bash
# Opens the current build: develop's newest commit on its own stack (alameen-current, ports 3900-3999),
# seeded, and the tab viewer on http://localhost:3990/.
#   STATE=<dir>             data folder: tabs.json, seen.json, notes/, run/, evidence/ (default ~/.claude/orchestrate/alameen/current)
#   VIEWER_PORT=3990        where the page is served
#   ALAMEEN=~/Personal/alameen   the alameen checkout (its worktree .claude/worktrees/current holds the build)
#   open.sh                 sync catch-up records from merged PRs, fetch, reset the worktree to origin/develop, start or refresh the stack, serve
#   LOCK_WAIT=600 open.sh   wait up to 600 s for another session's heavy job instead of failing at once
#   IDLE_MINUTES=60         the viewer stops everything (close.sh) after this long with no page activity
# Rerunnable: a second run with nothing new on develop rebuilds nothing and seeds nothing.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ALAMEEN="${ALAMEEN:-$HOME/Personal/alameen}"
MAIN="$ALAMEEN"
WT="$MAIN/.claude/worktrees/current"
BIN="$HOME/.cache/alameen-current/bin"
LOCK="$HOME/.cache/alameen-tmp/heavy.lock"
STATE="${STATE:-$HOME/.claude/orchestrate/alameen/current}"
VIEWER_PORT="${VIEWER_PORT:-3990}"
MIN_FREE_GB=6
export TMPDIR="$HOME/.cache/alameen-tmp"
mkdir -p "$TMPDIR" "$BIN" "$STATE/notes" "$STATE/run"

say() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

# Node 24 (Twenty wants ^24.5) and yarn 4 through corepack shims of our own, so no one else's PATH changes.
NODE24="$(ls -d "$HOME"/.local/share/mise/installs/node/24.*/bin "$HOME"/.nvm/versions/node/v24.*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -x "$NODE24/node" ] || die "no node 24 under ~/.local/share/mise/installs/node or ~/.nvm/versions/node"
export PATH="$BIN:$NODE24:$PATH"
[ -x "$BIN/yarn" ] || corepack enable --install-directory "$BIN" >/dev/null
export NODE_OPTIONS="--dns-result-order=ipv4first"

free_gb() { awk '/MemAvailable/ { printf "%d", $2 / 1048576 }' /proc/meminfo; }
need_ram() { local f; f="$(free_gb)"; [ "$f" -ge "$MIN_FREE_GB" ] || die "only ${f} GB RAM available, need ${MIN_FREE_GB}: close something or wait for another session's build"; }
# Heavy steps run one at a time across sessions. -o for up.sh, so the daemons it starts don't inherit the lock.
heavy() {
  local rc=0; flock -w "${LOCK_WAIT:-0}" -E 75 -o "$LOCK" "$@" || rc=$?
  [ "$rc" -eq 75 ] && die "another session holds $LOCK (rerun with LOCK_WAIT=600 to wait)"
  return "$rc"
}

# 0. Records from merged PRs into tabs.json (sync-tabs.mjs takes STATE/tabs.lock itself). Offline or gh failing keeps what is cached.
node "$HERE/sync-tabs.mjs" || say "could not sync catch-up records: keeping the cached tabs.json"

# 1. The worktree, pinned to origin/develop.
git -C "$MAIN" fetch -q origin develop
if [ ! -e "$WT/.git" ]; then
  say "creating worktree $WT"
  git -C "$MAIN" worktree add -q --detach "$WT" origin/develop
fi
BEFORE="$(git -C "$WT" rev-parse HEAD)"
git -C "$WT" reset -q --hard origin/develop
HEAD_SHA="$(git -C "$WT" rev-parse --short HEAD)"
say "worktree at $HEAD_SHA: $(git -C "$WT" log -1 --format=%s)"

# The stack's own ports and compose project. up.sh keeps APP_SECRET once made.
ENV="$WT/alameen/dev/.env"
if [ ! -f "$ENV" ]; then
  sed -e 's/^SERVER_PORT=.*/SERVER_PORT=3900/' -e 's/^FRONT_PORT=.*/FRONT_PORT=3901/' -e 's/^PG_PORT=.*/PG_PORT=3932/' \
      -e 's/^REDIS_PORT=.*/REDIS_PORT=3979/' -e 's/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=alameen-current/' \
      -e "s/^APP_SECRET=.*/APP_SECRET=$(openssl rand -hex 24)/" "$WT/alameen/dev/.env.example" >"$ENV"
fi
grep -q '^COMPOSE_PROJECT_NAME=alameen-current$' "$ENV" || die "$ENV is not the current-build stack's"

# A sibling worktree on the same lockfile or the same build stamp lends its files as reflinks (shared blocks
# on btrfs, no copy of the data): far faster than a fresh install or a 5 GB front build.
siblings() { for d in "$MAIN"/.claude/worktrees/*/; do d="${d%/}"; [ "$d" != "$WT" ] && echo "$d"; done; }
lend() { cp -a --reflink=always "$1" "$2" 2>/dev/null || cp -a --reflink=auto "$1" "$2"; }

# 2. Dependencies: yarn install when yarn.lock changed since the last one here.
LOCK_SUM="$(sha1sum "$WT/yarn.lock" | cut -d' ' -f1)"
if [ "$(cat "$STATE/run/yarn.lock.sha1" 2>/dev/null)" != "$LOCK_SUM" ] || [ ! -d "$WT/node_modules" ]; then
  if [ ! -d "$WT/node_modules" ]; then
    for s in $(siblings); do
      if [ -d "$s/node_modules" ] && [ "$(sha1sum "$s/yarn.lock" | cut -d' ' -f1)" = "$LOCK_SUM" ]; then
        say "borrowing node_modules from $(basename "$s") (same yarn.lock, reflink copy)"
        (cd "$s" && find . -name node_modules -prune -type d -not -path './.git/*') | while read -r nm; do
          mkdir -p "$WT/$(dirname "$nm")"; lend "$s/$nm" "$WT/$nm"
        done
        break
      fi
    done
  fi
  need_ram
  say "yarn install"
  heavy bash -c "cd '$WT' && yarn install >'$STATE/run/yarn-install.log' 2>&1" || { tail -20 "$STATE/run/yarn-install.log" >&2; exit 1; }
  echo "$LOCK_SUM" >"$STATE/run/yarn.lock.sha1"
fi

# 3. Builds: up.sh rebuilds anything stale. A sibling whose build stamp equals ours lends its build.
. "$WT/alameen/dev/lib.sh"
mkdir -p "$RUN_DIR"
for pair in "server:packages/twenty-server/dist" "front:packages/twenty-front/build"; do
  svc="${pair%%:*}"; out="${pair#*:}"; want="$(src_stamp "$svc")"
  [ "$(cat "$RUN_DIR/$svc.stamp" 2>/dev/null)" = "$want" ] && [ -d "$WT/$out" ] && continue
  for s in $(siblings); do
    if [ "$(cat "$s/alameen/dev/.run/$svc.stamp" 2>/dev/null)" = "$want" ] && [ -d "$s/$out" ]; then
      say "borrowing the $svc build from $(basename "$s") (same source stamp)"
      rm -rf "${WT:?}/$out"; lend "$s/$out" "$WT/$out"; echo "$want" >"$RUN_DIR/$svc.stamp"
      # The server runs on its workspace packages' builds too (twenty-shared/dist, twenty-emails/dist…); the
      # same stamp means the same packages/ tree, so theirs are ours.
      if [ "$svc" = server ]; then
        for dist in "$s"/packages/*/dist; do
          rel="${dist#"$s"/}"
          [ -d "$WT/$rel" ] || lend "$dist" "$WT/$rel"
        done
      fi
      break
    fi
  done
done
# A stale build is rebuilt by up.sh; never rebuild the front next to our own running stack (memory).
if [ "$BEFORE" != "$(git -C "$WT" rev-parse HEAD)" ] && { stale_build server "$SERVER_OUT" || stale_build front "$FRONT_OUT"; }; then
  say "develop moved and a build is stale: stopping the current-build services first"
  "$WT/alameen/dev/down.sh" >/dev/null
fi

# 4. The stack: up.sh builds what is stale, starts postgres, redis, server, worker and front, installs the app
#    and seeds. Front build peaks near 5 GB, so cap its heap.
# One stack only: when it already runs this commit and answers, reuse it as it is.
up_on_head() {
  [ "$(cat "$STATE/run/up.sha" 2>/dev/null)" = "$(git -C "$WT" rev-parse HEAD)" ] && is_running server && is_running worker && is_running front \
    && curl -fsS -o /dev/null --max-time 3 "http://localhost:$SERVER_PORT/healthz" && curl -fsS -o /dev/null --max-time 3 "http://localhost:$FRONT_PORT/"
}
load_env
if up_on_head; then
  say "stack alameen-current already runs $HEAD_SHA: reusing it"
else
rm -f "$STATE/run/up.sha"
need_ram
say "starting stack alameen-current (up.sh; a first run builds, which takes minutes)"
export NODE_OPTIONS="--dns-result-order=ipv4first --max-old-space-size=3072"
# On a brand-new database the first app install can fail on one workspace with "Application not found" (seen
# 2026-12-10, while the other workspace installed fine); app.sh installs only what is behind, so one rerun
# of the idempotent up.sh finishes it.
if ! heavy "$WT/alameen/dev/up.sh" >"$STATE/run/up.log" 2>&1; then
  grep -q 'alameen app install failed' "$STATE/run/up.log" || { tail -30 "$STATE/run/up.log" >&2; exit 1; }
  say "app install failed on a workspace; running up.sh once more"
  heavy "$WT/alameen/dev/up.sh" >"$STATE/run/up.log" 2>&1 || { tail -30 "$STATE/run/up.log" >&2; exit 1; }
fi
export NODE_OPTIONS="--dns-result-order=ipv4first"
grep -E 'sample data|stack is up' "$STATE/run/up.log" | sed 's/^/  /'
git -C "$WT" rev-parse HEAD >"$STATE/run/up.sha"
fi

# 5. The viewer.
PIDF="$STATE/run/viewer.pid"
viewer_pid() {
  local pid; [ -f "$PIDF" ] || return 1; read -r pid _ <"$PIDF" || return 1
  [ "$(awk '{print $22}' "/proc/$pid/stat" 2>/dev/null)" = "$(cut -d' ' -f2 "$PIDF")" ] && tr '\0' ' ' <"/proc/$pid/cmdline" | grep -q "server.mjs" && echo "$pid"
}
if pid="$(viewer_pid)"; then kill "$pid"; sleep 0.5; fi
STATE="$STATE" REPO="$WT" VIEWER_PORT="$VIEWER_PORT" IDLE_MINUTES="${IDLE_MINUTES:-60}" setsid nohup node "$HERE/server.mjs" >"$STATE/run/viewer.log" 2>&1 &
pid=$!; sleep 0.3
echo "$pid $(awk '{print $22}' "/proc/$pid/stat")" >"$PIDF"
for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://localhost:$VIEWER_PORT/" 2>/dev/null && break; sleep 0.5; done
curl -fsS -o /dev/null "http://localhost:$VIEWER_PORT/" || { cat "$STATE/run/viewer.log" >&2; die "viewer did not start"; }

cat <<MSG

Current build (develop $HEAD_SHA) is open:
  http://localhost:$VIEWER_PORT/
  close: STATE=$STATE $HERE/close.sh   (--wipe also deletes its database)
MSG
