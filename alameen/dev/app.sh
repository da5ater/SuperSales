#!/usr/bin/env bash
# The lever for the alameen Twenty app (packages/twenty-apps/alameen): brings every workspace to the
# app version in its package.json. Each step reads current state first, so a rerun changes nothing.
#   app.sh          build; publish when the version went up; flag it pre-installed; install it on
#                   workspaces that lack this version; then --check
#   app.sh --check  read-only: exit 1 and name each workspace (active or suspended, with a schema) without this version
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
ensure_dirs

APP_DIR="$REPO_ROOT/packages/twenty-apps/alameen"
APP_ID="$(grep -oE "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" "$APP_DIR/src/ids.ts" | head -1)"
VERSION="$(node -p "require('$APP_DIR/package.json').version")"
# Twenty's dev seed workspace Apple owns the registration: the tarball is uploaded into it.
OWNER_WORKSPACE=20202020-1c25-4d02-bf25-6aeccf7ea419

sql() { dc exec -T db psql -U postgres -d default -v ON_ERROR_STOP=1 -qtAc "$1"; }
# Workspaces that hold records: active or suspended, with a schema. Twenty's dev seed also makes Empty3
# and Empty4, test fixtures with no schema, no metadata and no users, where nothing can be installed.
LIVE="w.\"activationStatus\" in ('ACTIVE', 'SUSPENDED') and w.\"databaseSchema\" <> ''"
MANIFEST="$APP_DIR/.twenty/output/manifest.json"
# The ids of the objects, fields, indexes and views in the last build, as a SQL array.
manifest_ids() {
  [ -f "$MANIFEST" ] || die "no app build at $MANIFEST: run alameen/dev/app.sh"
  node -e 'const m = require(process.argv[1]);
    const ids = [...m.objects, ...m.objects.flatMap((o) => o.fields), ...m.fields, ...(m.indexes ?? []), ...(m.views ?? [])]
      .map((e) => e.universalIdentifier);
    console.log(`array[${ids.map((id) => `'"'"'${id}'"'"'`).join(",")}]::text[]`);' "$MANIFEST"
}
# Live workspaces without this app at $VERSION, or missing any of its metadata, one id per line. The version
# alone is not proof: a failed upgrade sync leaves core.application at the new version (seen on Twenty 2.9).
behind() {
  local ids; ids="$(manifest_ids)" || exit 1
  sql "select w.id from core.workspace w
       where $LIVE
         and (not exists (select 1 from core.application a
                          where a.\"workspaceId\" = w.id and a.\"universalIdentifier\" = '$APP_ID' and a.version = '$VERSION')
              or cardinality($ids) <> (select count(*) from (
                   select \"universalIdentifier\" from core.\"objectMetadata\" where \"workspaceId\" = w.id
                   union all select \"universalIdentifier\" from core.\"fieldMetadata\" where \"workspaceId\" = w.id
                   union all select \"universalIdentifier\" from core.\"indexMetadata\" where \"workspaceId\" = w.id
                   union all select \"universalIdentifier\" from core.view where \"workspaceId\" = w.id and \"deletedAt\" is null
                 ) present where present.\"universalIdentifier\"::text = any($ids)))
       order by w.id"
}
check() {
  local ws; ws="$(behind)"
  if [ -n "$ws" ]; then
    for id in $ws; do echo "MISSING alameen app $VERSION (or part of its metadata) on workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'"))"; done
    echo "fix: alameen/dev/app.sh"
    return 1
  fi
  echo "ok   alameen app $VERSION with all its objects, fields, indexes and views on all $(sql "select count(*) from core.workspace w where $LIVE") workspaces that hold records"
}
# semver_cmp a b prints -1, 0 or 1 (plain x.y.z versions only).
semver_cmp() {
  node -e 'const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number));
    const d = a.map((x, i) => x - b[i]).find((x) => x !== 0) ?? 0; console.log(Math.sign(d));' "$1" "$2"
}

if [ "${1:-}" = "--check" ]; then check; exit; fi

[ -d "$APP_DIR/node_modules" ] || { log "installing app dependencies"; (cd "$APP_DIR" && yarn install --immutable >"$RUN_DIR/app-yarn.log" 2>&1) || die "yarn install failed (log: $RUN_DIR/app-yarn.log)"; }

# The app's sources: every file git tracks or would track under the app folder, by content.
APP_SRC="$(cd "$REPO_ROOT" && git ls-files -co --exclude-standard -z -- packages/twenty-apps/alameen | xargs -0 sha1sum | sha1sum | cut -d' ' -f1)"
TARBALL="$APP_DIR/.twenty/output/alameen-$VERSION.tgz"
if [ "$(cat "$RUN_DIR/app.src" 2>/dev/null)" = "$APP_SRC" ] && [ -f "$TARBALL" ] && [ -f "$MANIFEST" ]; then
  log "alameen app $VERSION build is current"
else
  log "building alameen app $VERSION"
  (cd "$APP_DIR" && node -e '
    const { appBuild } = require("twenty-sdk/cli");
    appBuild({ appPath: process.cwd(), tarball: true }).then((r) => {
      if (!r.success) { console.error(r.error.message); process.exit(1); }
      console.log(r.data.tarballPath);
    });' >"$RUN_DIR/app-build.log" 2>&1) || { tail -n 30 "$RUN_DIR/app-build.log" >&2; die "app build failed (log: $RUN_DIR/app-build.log)"; }
  [ "$(tail -n 1 "$RUN_DIR/app-build.log")" = "$TARBALL" ] || die "the build wrote $(tail -n 1 "$RUN_DIR/app-build.log"), expected $TARBALL"
  echo "$APP_SRC" >"$RUN_DIR/app.src"
fi
MANIFEST_HASH="$(sha1sum "$MANIFEST" | cut -d' ' -f1)"

PUBLISHED="$(sql "select coalesce(\"latestAvailableVersion\", '') from core.\"applicationRegistration\" where \"universalIdentifier\" = '$APP_ID'")"
if [ -n "$PUBLISHED" ] && [ "$(semver_cmp "$VERSION" "$PUBLISHED")" -lt 0 ]; then
  die "package.json says $VERSION but $PUBLISHED is already published: versions only go up"
elif [ "$PUBLISHED" = "$VERSION" ]; then
  # The server refuses to replace a published version, so a changed app with the same version would never reach anyone.
  if [ -f "$RUN_DIR/app-$VERSION.manifest" ] && [ "$(cat "$RUN_DIR/app-$VERSION.manifest")" != "$MANIFEST_HASH" ]; then
    die "the app changed since $VERSION was published: bump \"version\" in packages/twenty-apps/alameen/package.json"
  fi
  log "version $VERSION is already published"
else
  log "publishing $VERSION (registered: ${PUBLISHED:-none})"
  TOKEN="$("$DEV_DIR/workspace-key.sh" "$OWNER_WORKSPACE")"
  (cd "$APP_DIR" && node -e '
    const { appDeploy } = require("twenty-sdk/cli");
    const [tarballPath, serverUrl, token] = process.argv.slice(1);
    appDeploy({ tarballPath, serverUrl, token }).then((r) => {
      if (!r.success) { console.error(r.error.message); process.exit(1); }
      console.log(`registered ${r.data.universalIdentifier}`);
    });' "$TARBALL" "http://localhost:$SERVER_PORT" "$TOKEN" >"$RUN_DIR/app-publish.log" 2>&1) \
    || { cat "$RUN_DIR/app-publish.log" >&2; die "publish failed (log: $RUN_DIR/app-publish.log)"; }
  echo "$MANIFEST_HASH" >"$RUN_DIR/app-$VERSION.manifest"
fi

# No API sets isPreInstalled. With it, Twenty installs the app on every workspace created from now on.
flagged="$(sql "update core.\"applicationRegistration\" set \"isPreInstalled\" = true
                where \"universalIdentifier\" = '$APP_ID' and not \"isPreInstalled\" returning id")"
[ -n "$flagged" ] && log "flagged the app pre-installed for new workspaces"

# Twenty's backfill logs an error for every workspace already at the version, so only pass the ones behind.
ws="$(behind)"
if [ -n "$ws" ]; then
  log "installing $VERSION on $(echo "$ws" | wc -l) workspace(s)"
  args=(); for id in $ws; do args+=(-w "$id"); done
  (cd "$SERVER_DIR" && node dist/command/command.js install-pre-installed-apps "${args[@]}" >"$RUN_DIR/app-install.log" 2>&1) \
    || { tail -n 30 "$RUN_DIR/app-install.log" >&2; die "install-pre-installed-apps failed (log: $RUN_DIR/app-install.log)"; }
  # The service swallows per-app failures: read them from the log.
  if grep -q "Failed to install" "$RUN_DIR/app-install.log"; then
    grep "Failed to install" "$RUN_DIR/app-install.log" | sed 's/\x1b\[[0-9;]*m//g' | head -n 5 >&2
    die "install failed on some workspace (log: $RUN_DIR/app-install.log). A failed upgrade still records the version: fix the app, bump \"version\", rerun"
  fi
else
  log "every workspace already has $VERSION"
fi
check
