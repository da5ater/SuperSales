#!/usr/bin/env bash
# Runs one command on this laptop with the box's server, Postgres and Redis reachable on the local ports that
# deploy.sh wrote into ~/.config/alameen-server/<box>/alameen.env, in alameen/dev's native mode. The tunnel
# closes when the command ends.
#   alameen/server/tunnel.sh root@<ip> node alameen/server/load-day.mjs --minutes 10
#   alameen/server/tunnel.sh root@<ip> alameen/dev/app.sh --check
set -euo pipefail
TARGET="${1:?usage: tunnel.sh <ssh-target> <command...>}"; shift
[ $# -gt 0 ] || { echo "usage: tunnel.sh <ssh-target> <command...>" >&2; exit 2; }
STATE="$HOME/.config/alameen-server/$(printf %s "$TARGET" | tr -c 'A-Za-z0-9.@_-' '_')"
[ -f "$STATE/alameen.env" ] || { echo "FAIL: no $STATE/alameen.env: run alameen/server/deploy.sh $TARGET first" >&2; exit 1; }
port() { grep "^$1=" "$STATE/alameen.env" | cut -d= -f2; }
for p in $(port SERVER_PORT) $(port PG_PORT) $(port REDIS_PORT); do
  ! ss -ltnH "sport = :$p" | grep -q . || { echo "FAIL: local port $p is taken (rerun deploy.sh with ALAMEEN_TUNNEL_PORT_BASE)" >&2; exit 1; }
done
read -r -a SSH_EXTRA <<<"${ALAMEEN_SSH_OPTS:-}"
SOCK="$STATE/tunnel.sock"
# Its own master connection: the forwards live and die with this command, and it is one connection against the
# box's SSH rate limit.
ssh -o BatchMode=yes -o ExitOnForwardFailure=yes "${SSH_EXTRA[@]}" -f -N -M -S "$SOCK" \
  -L "127.0.0.1:$(port SERVER_PORT):127.0.0.1:3000" -L "127.0.0.1:$(port PG_PORT):127.0.0.1:5432" -L "127.0.0.1:$(port REDIS_PORT):127.0.0.1:6379" "$TARGET"
trap 'ssh -S "$SOCK" -O exit "$TARGET" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 30); do curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$(port SERVER_PORT)/healthz" && break; sleep 1; done
ALAMEEN_BACKEND=native ALAMEEN_ENV_FILE="$STATE/alameen.env" ALAMEEN_ACCOUNTS="$STATE/accounts.json" "$@"
