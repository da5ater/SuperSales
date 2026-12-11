#!/usr/bin/env bash
# Installs or upgrades the shared Al-Amin server on one box, from this laptop. The same command does both:
# every step reads the box's state first, so a rerun with nothing new changes nothing.
#
#   alameen/server/deploy.sh <ssh-target> [--domain <name>] [--image <tag>] [--tls acme|internal]
#
#   <ssh-target>  root@<box ip> (Hetzner gives root with your SSH key)
#   --domain      the box's public name; default <ip with dashes>.sslip.io, which needs no domain purchase
#   --image       the image to run; default alameen-twenty:<HEAD short sha>, built here when missing
#   --tls         acme (Let's Encrypt, the default) or internal (a test VM with no public name)
#   env ALAMEEN_SSH_OPTS     extra ssh options (a test VM's port and key)
#   env ALAMEEN_BACKUP_REPO  the off-box restic repository, e.g. sftp:alameen-backup:/home/alameen-restic
#   env ALAMEEN_BACKUP_SSH   user@host:port that "alameen-backup" means on the box (a Storage Box: port 23)
#
# Steps: prepare the box (box-setup.sh) -> ship the image if the box lacks it -> write /opt/alameen (compose,
# Caddyfile, scripts; .env secrets are made once, on the box) -> backup before an upgrade -> start and wait for
# health (Twenty migrates on start) -> schedule the logic-function cron -> first run only: the two workspaces
# -> install the alameen app and our seed through an SSH tunnel (alameen/dev/app.sh and seed.mjs, native
# mode) -> server admin -> check https answers. Logins and the box's state stay on this laptop in
# ~/.config/alameen-server/<box>/ (0700).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
DEV_DIR="$REPO_ROOT/alameen/dev"
export TMPDIR="${ALAMEEN_TMPDIR:-$HOME/.cache/alameen-tmp}"; mkdir -p "$TMPDIR"
log() { printf '[deploy %s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
START=$SECONDS

TARGET="${1:-}"; [ -n "$TARGET" ] && [ "${TARGET#-}" = "$TARGET" ] || die "usage: deploy.sh <ssh-target> [--domain <name>] [--image <tag>] [--tls acme|internal]"
shift
DOMAIN=""; IMAGE=""; TLS_MODE=acme
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:?}"; shift 2;;
    --image) IMAGE="${2:?}"; shift 2;;
    --tls) TLS_MODE="${2:?}"; shift 2;;
    *) die "unknown option $1";;
  esac
done
case "$TLS_MODE" in acme|internal) ;; *) die "--tls is acme or internal";; esac
HOST="${TARGET#*@}"
if [ -z "$DOMAIN" ]; then
  [[ "$HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "give --domain when the target is not an IPv4 address"
  DOMAIN="${HOST//./-}.sslip.io"
fi
[[ "$DOMAIN" =~ ^[a-z0-9.-]+$ ]] || die "bad domain '$DOMAIN'"
# The default tag names what the image is built from: packages/ without our app and the desktop shell (those
# ship separately) plus the root files the Dockerfile copies. An app-only change keeps the tag, so no rebuild.
IMAGE_SOURCES=(packages ':(exclude)packages/twenty-apps' ':(exclude)packages/alameen-desktop' package.json yarn.lock .yarnrc.yml tsconfig.base.json nx.json .yarn)
image_tag() {
  echo "alameen-twenty:src-$( { git -C "$REPO_ROOT" ls-tree HEAD packages/ | grep -Ev '[[:space:]]packages/(twenty-apps|alameen-desktop)$'
    git -C "$REPO_ROOT" ls-tree HEAD package.json yarn.lock .yarnrc.yml tsconfig.base.json nx.json .yarn; } | sha1sum | cut -c1-12)"
}
IMAGE="${IMAGE:-$(image_tag)}"
[[ "$IMAGE" =~ ^[a-z0-9._/-]+:[A-Za-z0-9._-]+$ ]] || die "bad image tag '$IMAGE'"

STATE="$HOME/.config/alameen-server/$(printf %s "$TARGET" | tr -c 'A-Za-z0-9.@_-' '_')"
install -d -m 0700 "$STATE" "$STATE/run"
read -r -a SSH_EXTRA <<<"${ALAMEEN_SSH_OPTS:-}"
# One shared connection: the box's firewall rate-limits new SSH connections (ufw limit: 6 in 30 s, then a block),
# and a deploy makes dozens of ssh calls.
SSH_OPTS=(-o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=15
  -o ControlMaster=auto -o "ControlPath=$HOME/.cache/alameen-ssh-%C" -o ControlPersist=120 "${SSH_EXTRA[@]}")
box() { ssh "${SSH_OPTS[@]}" "$TARGET" "$@"; }
dc_box() { box "docker compose -f /opt/alameen/compose.yml $*"; }
sql_box() { printf '%s' "$1" | box "docker compose -f /opt/alameen/compose.yml exec -T db psql -U postgres -d default -v ON_ERROR_STOP=1 -tA"; }

log "box $TARGET, https://$DOMAIN, image $IMAGE, tls $TLS_MODE"
box true || die "cannot ssh to $TARGET as root with your key"
box 'cat > /tmp/alameen-box-setup.sh && bash /tmp/alameen-box-setup.sh </dev/null; rc=$?; rm -f /tmp/alameen-box-setup.sh; exit $rc' <"$HERE/box-setup.sh" \
  || die "box setup failed"

# The image is built here (the repo is private, so the box cannot pull it) and streamed over SSH.
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  [ "$IMAGE" = "$(image_tag)" ] || die "image $IMAGE is not on this laptop"
  [ -z "$(git -C "$REPO_ROOT" status --porcelain -- "${IMAGE_SOURCES[@]}")" ] || die "the image's sources have uncommitted changes: the tag would not match its contents"
  # Twenty refuses to start unless APP_VERSION is semver; it is the upstream release this fork is on.
  TWENTY_VERSION="$(grep -oE "'[0-9]+\.[0-9]+\.[0-9]+'" "$REPO_ROOT/packages/twenty-server/src/engine/core-modules/upgrade/constants/twenty-current-version.constant.ts" | tr -d "'")"
  [ -n "$TWENTY_VERSION" ] || die "no TWENTY_CURRENT_VERSION in twenty-server"
  log "building $IMAGE (twenty server and front; about 20 minutes, needs ~6 GB RAM)"
  # --network host: the build container's own DNS dropped lookups (EAI_AGAIN) under yarn's ~2,500 parallel fetches.
  flock "$TMPDIR/heavy.lock" docker build --network host --target twenty -f "$REPO_ROOT/packages/twenty-docker/twenty/Dockerfile" \
    --build-arg APP_VERSION="$TWENTY_VERSION" -t "$IMAGE" "$REPO_ROOT" >"$STATE/image-build.log" 2>&1 \
    || { tail -n 30 "$STATE/image-build.log" >&2; die "image build failed (log: $STATE/image-build.log)"; }
fi
if box "docker image inspect $IMAGE >/dev/null 2>&1"; then
  log "box already has $IMAGE"
else
  log "sending $IMAGE to the box ($(docker image inspect "$IMAGE" --format '{{.Size}}' | awk '{printf "%.0f MB unpacked", $1/1e6}'))"
  docker save "$IMAGE" | zstd -q -T0 -3 | box 'zstd -q -d | docker load -q' >/dev/null || die "could not send the image"
fi

for f in compose.yml Caddyfile backup.sh restore.sh; do
  box "cat > /opt/alameen/$f.new && if cmp -s /opt/alameen/$f.new /opt/alameen/$f; then rm /opt/alameen/$f.new; else mv /opt/alameen/$f.new /opt/alameen/$f; fi" <"$HERE/$f"
done
box 'chmod 0700 /opt/alameen/backup.sh /opt/alameen/restore.sh'

# .env: secrets are made on the box once and copied to $STATE/box-secrets.env (0600) on this laptop, because a
# box that dies takes them along: RESTIC_PASSWORD opens the off-box backups, APP_SECRET decrypts what Twenty
# encrypted. A new box with no .env gets the saved ones back. The rest is set on every deploy.
SECRET_KEYS='^(APP_SECRET|PG_PASSWORD|REDIS_PASSWORD|RESTIC_PASSWORD)='
if ! box "test -s /opt/alameen/.env" && [ -s "$STATE/box-secrets.env" ]; then
  box "umask 077; cat > /opt/alameen/.env" <"$STATE/box-secrets.env"
  log "new box: its .env starts from this laptop's saved secrets (same backups password and APP_SECRET)"
fi
# HEALTHY_IMAGE is written only once a deploy's stack came up healthy, so a rerun after a failed upgrade
# (half-migrated database, dropped ssh) still sees an upgrade and takes another dated copy first.
prev_image="$(box "f=/opt/alameen/.env; grep -s '^HEALTHY_IMAGE=' \$f || grep -s '^ALAMEEN_IMAGE=' \$f" | cut -d= -f2 || true)"
new_backup_key="$(box "bash -s" <<EOF
set -euo pipefail
cd /opt/alameen; umask 077; touch .env
setkey() { if grep -q "^\$1=" .env; then sed -i "s|^\$1=.*|\$1=\$2|" .env; else echo "\$1=\$2" >>.env; fi; }
for k in APP_SECRET PG_PASSWORD REDIS_PASSWORD RESTIC_PASSWORD; do grep -q "^\$k=." .env || setkey "\$k" "\$(openssl rand -hex 32)"; done
setkey ALAMEEN_IMAGE '$IMAGE'
setkey DOMAIN '$DOMAIN'
setkey TLS_MODE '$TLS_MODE'
[ -z '${ALAMEEN_BACKUP_REPO:-}' ] || setkey RESTIC_REPOSITORY '${ALAMEEN_BACKUP_REPO:-}'
if [ -n '${ALAMEEN_BACKUP_SSH:-}' ]; then
  spec='${ALAMEEN_BACKUP_SSH:-}'; userhost="\${spec%:*}"; port="\${spec##*:}"
  install -d -m 0700 /root/.ssh
  [ -f /root/.ssh/alameen_backup ] || { ssh-keygen -q -t ed25519 -N '' -C alameen-backup -f /root/.ssh/alameen_backup; echo new; }
  printf 'Host alameen-backup\n  HostName %s\n  User %s\n  Port %s\n  IdentityFile /root/.ssh/alameen_backup\n  StrictHostKeyChecking accept-new\n' \
    "\${userhost#*@}" "\${userhost%@*}" "\$port" >/root/.ssh/config.alameen
  if ! grep -qx 'Include /root/.ssh/config.alameen' /root/.ssh/config 2>/dev/null; then
    { echo 'Include /root/.ssh/config.alameen'; cat /root/.ssh/config 2>/dev/null || true; } >/root/.ssh/config.tmp
    mv /root/.ssh/config.tmp /root/.ssh/config
  fi
fi
EOF
)" || die "could not write /opt/alameen/.env"
(umask 077; box "grep -E '$SECRET_KEYS' /opt/alameen/.env" >"$STATE/box-secrets.env.new") && mv "$STATE/box-secrets.env.new" "$STATE/box-secrets.env" \
  || die "could not save the box's secrets on this laptop"

# Before a new image touches the database: a dated copy that nothing overwrites (backups/before-upgrade-*).
if [ -n "$prev_image" ] && [ "$prev_image" != "$IMAGE" ] && box "docker volume inspect alameen_db >/dev/null 2>&1"; then
  log "upgrade $prev_image -> $IMAGE: dated local backup first"
  box "/opt/alameen/backup.sh --before-upgrade" || die "pre-upgrade backup failed: nothing changed"
fi

if [ "$TLS_MODE" = internal ]; then
  # Node reads NODE_EXTRA_CA_CERTS at start: Caddy makes its CA first and the server and worker start after.
  dc_box "up -d caddy" >/dev/null 2>&1
  for i in $(seq 1 30); do
    dc_box "exec -T caddy cat /data/caddy/pki/authorities/local/root.crt" 2>/dev/null | box "cat > /opt/alameen/extra-ca.crt.new" \
      && box "test -s /opt/alameen/extra-ca.crt.new" && break
    [ "$i" = 30 ] && die "Caddy made no internal CA"; sleep 1
  done
  box "cd /opt/alameen && if cmp -s extra-ca.crt.new extra-ca.crt; then rm extra-ca.crt.new; else mv extra-ca.crt.new extra-ca.crt; fi; chmod 644 extra-ca.crt"
else
  box ": > /opt/alameen/extra-ca.crt; chmod 644 /opt/alameen/extra-ca.crt"
fi
log "starting the stack (the server migrates first; an upgrade can take minutes)"
dc_box "up -d --wait --wait-timeout 900 --remove-orphans" >"$STATE/compose-up.log" 2>&1 \
  || { tail -n 20 "$STATE/compose-up.log" >&2; dc_box "logs --tail 40 server" >&2 || true; die "the stack did not become healthy"; }
# A file bind mount keeps the old inode, so a changed Caddyfile reaches Caddy only through a new container.
# Decided from the box (Caddyfile newer than the running Caddy), so a deploy that died halfway still gets it.
caddy_stale="$(box 'c=$(docker compose -f /opt/alameen/compose.yml ps -q caddy); [ -n "$c" ] || exit 0
  started=$(date -d "$(docker inspect -f "{{.State.StartedAt}}" "$c")" +%s)
  [ "$started" -ge "$(stat -c %Y /opt/alameen/Caddyfile)" ] || echo stale')"
[ -z "$caddy_stale" ] || dc_box "up -d --force-recreate --no-deps caddy" >/dev/null 2>&1 || die "could not restart caddy"
box "cd /opt/alameen && if grep -q '^HEALTHY_IMAGE=' .env; then sed -i 's|^HEALTHY_IMAGE=.*|HEALTHY_IMAGE=$IMAGE|' .env; else echo 'HEALTHY_IMAGE=$IMAGE' >>.env; fi"

if [ "$(dc_box "exec -T redis redis-cli exists bull:cron-queue:repeat:CronTriggerCronJob" | tr -d '\r')" != 1 ]; then
  dc_box "exec -T server node dist/command/command cron:trigger:start-cron-trigger" >"$STATE/cron.log" 2>&1 \
    || { cat "$STATE/cron.log" >&2; die "could not schedule the logic-function cron"; }
  log "logic-function cron scheduled"
fi

# Logins: the dev accounts' shape with this box's own random passwords, made once and kept here.
ACCOUNTS="$STATE/accounts.json"
workspaces="$(sql_box 'select count(*) from core.workspace')"
if [ ! -f "$ACCOUNTS" ] && [ "$workspaces" != 0 ]; then
  die "the box has workspaces but $ACCOUNTS is gone: new passwords would not match. Restore that file (or reset the passwords in the app and write them there), then rerun"
fi
if [ ! -f "$ACCOUNTS" ]; then
  (umask 077; node -e '
    const a = require(process.argv[1]); const { randomBytes } = require("node:crypto");
    for (const ws of Object.values(a)) for (const u of Object.values(ws)) if (u && u.email) u.password = randomBytes(12).toString("base64url");
    process.stdout.write(JSON.stringify(a, null, 2) + "\n");' "$DEV_DIR/accounts.json" >"$ACCOUNTS")
  log "made this box's logins: $ACCOUNTS"
fi
ours_name="$(node -p 'require(process.argv[1]).ours.workspace' "$ACCOUNTS")"
if [ "$workspaces" != 0 ] && [ -z "$(sql_box "select id from core.workspace where \"displayName\" = '$ours_name'")" ]; then
  die "the box has $workspaces workspace(s) but not $ours_name: a first run stopped half-way. On a box with no real data yet: ssh $TARGET docker compose -f /opt/alameen/compose.yml down -v, then rerun"
fi
if [ "$workspaces" = 0 ]; then
  log "first run: making the workspaces through Twenty's sign-up"
  # Straight into the server container's /tmp, readable by its user only, and removed whatever happens.
  dc_box "exec -T server sh -c 'umask 077; cat > /tmp/accounts.json'" <"$ACCOUNTS"
  dc_box "exec -T server sh -c 'cat > /tmp/create-workspaces.cjs'" <"$DEV_DIR/create-workspaces.cjs"
  rc=0; dc_box "exec -T -e ALAMEEN_ACCOUNTS=/tmp/accounts.json -e TWENTY_SERVER_DIST=/app/packages/twenty-server/dist server node /tmp/create-workspaces.cjs" >"$STATE/create-workspaces.log" 2>&1 || rc=$?
  dc_box "exec -T server rm -f /tmp/accounts.json /tmp/create-workspaces.cjs"
  [ "$rc" = 0 ] || { cat "$STATE/create-workspaces.log" >&2; die "workspace sign-up failed"; }
  cat "$STATE/create-workspaces.log"
fi

# The app and seed scripts talk to Postgres, Redis and the server on 127.0.0.1 ports; tunnel.sh makes the
# box's look local for one command. TWENTY_COMMAND runs Twenty's CLI inside the server container.
PORT_BASE="${ALAMEEN_TUNNEL_PORT_BASE:-3860}"
cat >"$STATE/twenty-command" <<EOF
#!/usr/bin/env bash
exec ssh ${SSH_OPTS[*]@Q} ${TARGET@Q} docker compose -f /opt/alameen/compose.yml exec -T server node dist/command/command "\$@"
EOF
chmod 0700 "$STATE/twenty-command"
secrets="$(grep -E '^(APP_SECRET|PG_PASSWORD)=' "$STATE/box-secrets.env"; grep '^REDIS_PASSWORD=' "$STATE/box-secrets.env" | sed 's/^REDIS_PASSWORD=/REDISCLI_AUTH=/')"
REDIS_CLI="$(command -v redis-cli || command -v valkey-cli)" || die "redis-cli or valkey-cli is needed on this laptop"
(umask 077; cat >"$STATE/alameen.env" <<EOF
$secrets
SERVER_PORT=$PORT_BASE
FRONT_PORT=$PORT_BASE
PG_PORT=$((PORT_BASE + 1))
REDIS_PORT=$((PORT_BASE + 2))
RUN_DIR=$STATE/run
SERVER_CWD=/nonexistent-twenty-runs-on-the-box
REDIS_CLI=$REDIS_CLI
TWENTY_COMMAND=$STATE/twenty-command
EOF
)
"$HERE/tunnel.sh" "$TARGET" "$DEV_DIR/app.sh" || die "alameen app install failed (see above)"
seeded="$("$HERE/tunnel.sh" "$TARGET" node "$DEV_DIR/seed.mjs" 2>"$STATE/seed.log")" || { cat "$STATE/seed.log" >&2; die "seed.mjs failed (log: $STATE/seed.log)"; }
log "seed: $seeded"

# Twenty makes whoever signed up first the server admin (the hidden test login): move it to our owner.
ADMIN_EMAIL="$(node -p 'Object.values(require(process.argv[1])).flatMap(w => Object.values(w)).find(u => u && u.serverAdmin).email' "$ACCOUNTS")"
[[ "$ADMIN_EMAIL" =~ ^[a-z0-9.@_-]+$ ]] || die "no serverAdmin login in $ACCOUNTS"
admins() { sql_box 'select string_agg(email, '"','"' order by email) from core."user" where "canAccessFullAdminPanel" and "canImpersonate" and "deletedAt" is null'; }
if [ "$(admins)" != "$ADMIN_EMAIL" ]; then
  sql_box "update core.\"user\" set \"canAccessFullAdminPanel\" = (email = '$ADMIN_EMAIL'), \"canImpersonate\" = (email = '$ADMIN_EMAIL')
    where (\"canAccessFullAdminPanel\" or \"canImpersonate\") <> (email = '$ADMIN_EMAIL') or (\"canAccessFullAdminPanel\" <> \"canImpersonate\")" >/dev/null
  [ "$(admins)" = "$ADMIN_EMAIL" ] || die "could not make $ADMIN_EMAIL the server admin"
  log "server admin: $ADMIN_EMAIL"
fi

# Old images: keep this one and the one it replaced (a rollback is a rerun with --image <previous>).
box "docker images alameen-twenty --format '{{.Repository}}:{{.Tag}}' | grep -vxF -e '$IMAGE' -e '${prev_image:-none}' | xargs -r docker rmi -f >/dev/null; docker image prune -f >/dev/null" || true

# The public side: Caddy on 443 with a certificate for $DOMAIN (asked from the box itself, so DNS is not needed here).
insecure=""; [ "$TLS_MODE" = internal ] && insecure="-k"
for i in $(seq 1 60); do
  box "curl -fsS $insecure --max-time 5 --resolve $DOMAIN:443:127.0.0.1 -o /dev/null https://$DOMAIN/healthz" 2>/dev/null && break
  [ "$i" = 60 ] && { dc_box "logs --tail 30 caddy" >&2 || true; die "https://$DOMAIN does not answer (certificate or proxy)"; }
  sleep 2
done
backup_note="off the box: $(box "grep -q '^RESTIC_REPOSITORY=.' /opt/alameen/.env && echo on || echo 'NOT SET (README: Backups off the box)'")"
last_backup="$(box "systemctl show alameen-backup.service -p Result -p ExecMainExitTimestamp --value | paste -sd ' '" 2>/dev/null || true)"
case "$last_backup" in *" "?*) ;; *) last_backup="none yet" ;; esac
cat <<MSG

Al-Amin server is up at https://$DOMAIN in $((SECONDS - START))s (image $IMAGE)
  open          https://$DOMAIN in a browser (the desktop app connects to it once slice 2 of #98 lands)
  logins        $ACCOUNTS  (keep this file; only copy, never commit)
  backups       nightly 00:30 UTC on the box, $backup_note; last nightly run: $last_backup
  upgrade       git pull, then run this same command again
MSG
if [ -n "$new_backup_key" ] && [ -n "${ALAMEEN_BACKUP_SSH:-}" ]; then
  backup_host="${ALAMEEN_BACKUP_SSH%:*}"
  cat <<MSG
  NEW BACKUP KEY  this box made a new key for the Storage Box; until it is installed, backups fail. Run once:
    ssh ${TARGET} cat /root/.ssh/alameen_backup.pub | ssh -p ${ALAMEEN_BACKUP_SSH##*:} ${backup_host} install-ssh-key
MSG
fi
