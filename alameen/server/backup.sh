#!/usr/bin/env bash
# Nightly backup on the box (alameen-backup.timer), also run by deploy.sh before every upgrade.
# Dumps the database (pg_dump -Fc) and the uploaded files into /opt/alameen/backups/latest, checks the dump
# reads back, then sends both off the box into the restic repository in .env (encrypted; the Storage Box over
# SFTP), keeping 14 daily and 8 weekly snapshots. With no off-box repository configured it keeps only the local
# copy and exits 2, so the timer shows failed until one is set: a box-only backup dies with the box.
#   backup.sh                local dump, then off box
#   backup.sh --before-upgrade  a dated local copy in backups/before-upgrade-<time>, never overwritten (deploy.sh
#                               runs it before a new image touches the database; the 5 newest are kept)
#   backup.sh --test-restore restore the newest off-box snapshot into a scratch database and compare people counts
set -euo pipefail
cd /opt/alameen
set -a; . ./.env; set +a
# One backup or restore at a time: the nightly timer and a deploy's pre-upgrade copy would share files.
exec 9>/opt/alameen/backups/.lock
flock -w 3600 9 || { echo "FAIL: another backup or restore holds backups/.lock" >&2; exit 1; }
log() { printf '[backup %s] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
dc() { docker compose -f /opt/alameen/compose.yml "$@"; }
sql() { dc exec -T db psql -U postgres -d "${2:-default}" -v ON_ERROR_STOP=1 -tAc "$1" </dev/null; }
MODE="${1:-}"
offbox() { [ -n "${RESTIC_REPOSITORY:-}" ]; }
# Our workspace's schema; the people count is the restore check's yardstick.
schema() { sql "select \"databaseSchema\" from core.workspace where \"activationStatus\" = 'ACTIVE' order by \"createdAt\" desc limit 1"; }

if [ "$MODE" = --test-restore ]; then
  offbox || die "no RESTIC_REPOSITORY in /opt/alameen/.env: nothing off the box to restore from"
  SCHEMA="$(schema)"; [[ "$SCHEMA" =~ ^workspace_[a-z0-9]+$ ]] || die "no workspace schema (got '$SCHEMA')"
  live="$(sql "select count(*) from \"$SCHEMA\".person")"
  WORK="$(mktemp -d /opt/alameen/backups/restore.XXXXXX)"
  SCRATCH="alameen_restore_$(date -u +%Y%m%d%H%M%S)"
  cleanup() { sql "DROP DATABASE IF EXISTS \"$SCRATCH\"" postgres >/dev/null 2>&1 || true; rm -rf "$WORK"; }
  trap cleanup EXIT
  restic restore latest --target "$WORK" >/dev/null || die "restic restore failed"
  DUMP="$WORK/opt/alameen/backups/latest/db.dump"
  [ -s "$DUMP" ] || die "the newest snapshot has no db.dump"
  sql "CREATE DATABASE \"$SCRATCH\"" postgres >/dev/null
  # pg_restore warns about harmless things (extensions that exist); the count is the real test.
  dc exec -T db pg_restore -U postgres -d "$SCRATCH" --no-owner <"$DUMP" >/dev/null 2>&1 || true
  restored="$(sql "select count(*) from \"$SCHEMA\".person" "$SCRATCH")" || die "the restored database has no $SCHEMA.person"
  log "people live $live, in the newest off-box snapshot $restored"
  [ "$restored" -gt 0 ] || die "restore check FAILED: the snapshot holds no people"
  log "restore check PASSED (scratch database dropped)"
  exit 0
fi

dc exec -T db pg_isready -U postgres -d default -q || die "Postgres is not running"
OUT=/opt/alameen/backups/latest
rm -rf "$OUT.new"; mkdir -p "$OUT.new"
dc exec -T db pg_dump -U postgres -d default -Fc >"$OUT.new/db.dump" || die "pg_dump failed"
dc exec -T db pg_restore -l <"$OUT.new/db.dump" >/dev/null || die "the dump does not read back"
# A fresh container on the same volume, so a crash-looping server does not stop the nightly copy of the files.
dc run --rm --no-deps -T --entrypoint tar server -C /app/packages/twenty-server/.local-storage -czf - . >"$OUT.new/storage.tgz" 2>/dev/null \
  || die "could not archive uploaded files"
date -u +%Y-%m-%dT%H:%M:%SZ >"$OUT.new/taken-at"
rm -rf "$OUT.old"; [ -d "$OUT" ] && mv "$OUT" "$OUT.old"; mv "$OUT.new" "$OUT"; rm -rf "$OUT.old"
log "local copy: db $(du -h "$OUT/db.dump" | cut -f1), files $(du -h "$OUT/storage.tgz" | cut -f1)"

if [ "$MODE" = --before-upgrade ]; then
  KEEP="/opt/alameen/backups/before-upgrade-$(date -u +%Y%m%dT%H%M%SZ)"
  cp -a "$OUT" "$KEEP"
  ls -1d /opt/alameen/backups/before-upgrade-* | head -n -5 | xargs -r rm -rf
  log "kept as $KEEP"
  exit 0
fi
if ! offbox; then
  log "NOT OFF THE BOX: set RESTIC_REPOSITORY (alameen/server/README.md, 'Backups off the box') and rerun deploy.sh"
  exit 2
fi
restic cat config >/dev/null 2>&1 || { restic init >/dev/null || die "restic init failed on $RESTIC_REPOSITORY"; log "made the off-box repository"; }
restic backup --quiet --tag nightly "$OUT" || die "restic backup failed"
restic forget --quiet --tag nightly --keep-daily 14 --keep-weekly 8 --prune || die "restic forget failed"
log "off the box: $(restic snapshots --tag nightly --compact 2>/dev/null | grep -c '^[0-9a-f]\{8\} ') snapshot(s) in $RESTIC_REPOSITORY"
