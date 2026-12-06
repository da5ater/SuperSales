#!/usr/bin/env bash
# Back up the dev database (pg_dump, custom format) and Twenty's local file storage into
# alameen/dev/.run/backups/<timestamp>/. With --test-restore it then restores that dump into a
# scratch database on the same Postgres, checks the Apple workspace person count matches the live
# one, and drops the scratch database. The live database is only read (dump and counts).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
TEST=false; [ "${1:-}" = "--test-restore" ] && TEST=true
psql_live() { dc exec -T db psql -U postgres -d default -tAc "$1"; }
dc exec -T db pg_isready -U postgres -d default -q || die "Postgres is not running: run alameen/dev/up.sh"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$RUN_DIR/backups/$STAMP"
mkdir -p "$OUT"
SCHEMA="$(psql_live "select \"databaseSchema\" from core.workspace where \"displayName\" = 'Apple'")"
[[ "$SCHEMA" =~ ^workspace_[a-z0-9]+$ ]] || die "Apple workspace schema not found (got '$SCHEMA'): is the stack seeded?"
count_live() { psql_live "select count(*) from \"$SCHEMA\".person"; }

before="$(count_live)"
dc exec -T db pg_dump -U postgres -d default -Fc >"$OUT/db.dump" || die "pg_dump failed"
after="$(count_live)"
[ -s "$OUT/db.dump" ] && dc exec -T db pg_restore -l <"$OUT/db.dump" >/dev/null || die "dump is empty or unreadable"
log "database dumped: $OUT/db.dump ($(du -h "$OUT/db.dump" | cut -f1)), Apple people $after"

# Local file storage (attachments, avatars). S3 or other drivers keep files elsewhere and are not copied.
STORAGE_TYPE="$(grep -E '^STORAGE_TYPE=' "$SERVER_DIR/.env" | tail -1 | cut -d= -f2 || true)"; STORAGE_TYPE="${STORAGE_TYPE:-local}"
STORAGE_PATH="$(grep -E '^STORAGE_LOCAL_PATH=' "$SERVER_DIR/.env" | tail -1 | cut -d= -f2 || true)"; STORAGE_PATH="${STORAGE_PATH:-.local-storage}"
case "$STORAGE_PATH" in /*) ;; *) STORAGE_PATH="$SERVER_DIR/$STORAGE_PATH";; esac
if [ "$STORAGE_TYPE" != local ]; then
  log "STORAGE_TYPE=$STORAGE_TYPE: files live outside this machine, not copied"
elif [ -d "$STORAGE_PATH" ]; then
  tar -czf "$OUT/storage.tgz" -C "$STORAGE_PATH" . && log "local storage archived: $OUT/storage.tgz ($(du -h "$OUT/storage.tgz" | cut -f1))"
else
  log "no local storage folder at $STORAGE_PATH (nothing uploaded yet)"
fi

$TEST || { log "backup done: $OUT"; exit 0; }

SCRATCH="alameen_restore_${STAMP,,}"
[[ "$SCRATCH" =~ ^alameen_restore_[a-z0-9]+$ ]] || die "bad scratch name $SCRATCH"
drop_scratch() { dc exec -T db psql -U postgres -d postgres -qc "DROP DATABASE IF EXISTS \"$SCRATCH\"" >/dev/null 2>&1 || true; }
trap drop_scratch EXIT
log "restoring into scratch database $SCRATCH (live database untouched)"
dc exec -T db psql -U postgres -d postgres -qc "CREATE DATABASE \"$SCRATCH\"" || die "could not create scratch database"
# pg_restore exits non-zero on harmless warnings (already-existing extensions); the count check below is the real test.
dc exec -T db pg_restore -U postgres -d "$SCRATCH" --no-owner <"$OUT/db.dump" >"$OUT/restore.log" 2>&1 || log "pg_restore reported messages (see $OUT/restore.log)"
restored="$(dc exec -T db psql -U postgres -d "$SCRATCH" -tAc "select count(*) from \"$SCHEMA\".person")" \
  || die "restored database has no $SCHEMA.person (log: $OUT/restore.log)"
if [ "$restored" != "$before" ] && [ "$restored" != "$after" ]; then
  die "restore check FAILED: Apple people live $before..$after, restored $restored"
fi
ws="$(dc exec -T db psql -U postgres -d "$SCRATCH" -tAc "select count(*) from core.workspace where \"displayName\" = 'Apple'")"
[ "$ws" = 1 ] || die "restore check FAILED: Apple workspace missing in the restored database"
drop_scratch; trap - EXIT
left="$(psql_live "select count(*) from pg_database where datname = '$SCRATCH'")"
[ "$left" = 0 ] || die "scratch database $SCRATCH was not dropped"
log "restore check PASSED: Apple people live $after, restored $restored; scratch database dropped"
