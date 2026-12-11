#!/usr/bin/env bash
# Puts a backup back on the box: the database and the uploaded files, replacing what is there now.
# Takes a dated copy of the current database and files first (backups/before-restore-<time>, never removed by
# these scripts), so a wrong restore can be undone with: ./restore.sh dir:backups/before-restore-<time>
#   restore.sh latest-local         the newest local dump (backups/latest)
#   restore.sh <restic snapshot>    an off-box snapshot ("latest" or an id from `restic snapshots`)
#   restore.sh dir:<path>           a folder holding db.dump and storage.tgz (a before-restore or before-upgrade copy)
# Run on the box as root: cd /opt/alameen && ./restore.sh latest
set -euo pipefail
cd /opt/alameen
set -a; . ./.env; set +a
exec 9>/opt/alameen/backups/.lock
flock -w 3600 9 || { echo "FAIL: another backup or restore holds backups/.lock" >&2; exit 1; }
log() { printf '[restore %s] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
dc() { docker compose -f /opt/alameen/compose.yml "$@"; }
FROM="${1:?usage: restore.sh latest-local | <restic snapshot id or latest>}"

WORK="$(mktemp -d /opt/alameen/backups/restore.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
if [ "$FROM" = latest-local ]; then
  SRC=/opt/alameen/backups/latest
elif [ "${FROM#dir:}" != "$FROM" ]; then
  SRC="$(cd /opt/alameen && realpath "${FROM#dir:}")"
else
  [ -n "${RESTIC_REPOSITORY:-}" ] || die "no RESTIC_REPOSITORY in .env"
  restic restore "$FROM" --target "$WORK" >/dev/null || die "restic restore $FROM failed"
  SRC="$WORK/opt/alameen/backups/latest"
fi
[ -s "$SRC/db.dump" ] && [ -f "$SRC/storage.tgz" ] || die "no db.dump and storage.tgz in $SRC"
log "restoring the backup taken at $(cat "$SRC/taken-at" 2>/dev/null || echo unknown)"

SAFE="/opt/alameen/backups/before-restore-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$SAFE"
dc exec -T db pg_dump -U postgres -d default -Fc >"$SAFE/db.dump" || die "could not save the current database first"
dc run --rm --no-deps -T --entrypoint tar server -C /app/packages/twenty-server/.local-storage -czf - . >"$SAFE/storage.tgz" 2>/dev/null \
  || die "could not save the current files first"
log "current state saved in $SAFE (undo: ./restore.sh dir:$SAFE)"

dc stop caddy worker server >/dev/null 2>&1
dc exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -qc 'DROP DATABASE "default" WITH (FORCE)' -c 'CREATE DATABASE "default"' \
  || die "could not recreate the database"
dc exec -T db pg_restore -U postgres -d default --no-owner <"$SRC/db.dump" >"$SAFE/pg_restore.log" 2>&1 \
  || die "pg_restore failed ($SAFE/pg_restore.log); the stack is stopped. Undo: ./restore.sh dir:$SAFE"
dc run --rm --no-deps -T --entrypoint sh server -c 'find /app/packages/twenty-server/.local-storage -mindepth 1 -delete && tar -C /app/packages/twenty-server/.local-storage -xzf -' \
  <"$SRC/storage.tgz" || die "could not restore uploaded files; the stack is stopped. Undo: ./restore.sh dir:$SAFE"
# Redis holds the old database's cached metadata; flushing also drops the cron trigger, scheduled again below.
dc exec -T redis redis-cli FLUSHALL >/dev/null
dc up -d --wait >/dev/null 2>&1 || die "the stack did not come back up"
dc exec -T server node dist/command/command cron:trigger:start-cron-trigger >/dev/null || die "could not schedule the cron trigger"
log "restored and running"
# Each copy is a whole dump plus every file: keep the 5 newest on the 40 GB disk (only now that $SRC was read).
ls -1d /opt/alameen/backups/before-restore-* | head -n -5 | xargs -r rm -rf
