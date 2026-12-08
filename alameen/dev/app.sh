#!/usr/bin/env bash
# The lever for the alameen Twenty app (packages/twenty-apps/alameen): brings every workspace to the
# app version in its package.json. Each step reads current state first, so a rerun changes nothing.
#   app.sh          build; publish when the version went up; flag it pre-installed; install it on
#                   workspaces that lack this version; then --check
#   app.sh --check  read-only: exit 1 and name each workspace (active or suspended, with a schema) without this version
#                   or missing an object, field or index of it, or whose Twenty objects, fields, cards or menu drifted
#                   from src/make-it-ours/state.ts; exit 1 when the app sources changed since the last build.
#                   A view a user deleted is only a warning: it never blocks a running stack.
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
# The ids of the last build's objects, fields and indexes (kind "schema") or views (kind "views"), as a SQL array.
manifest_ids() {
  [ -f "$MANIFEST" ] || die "no app build at $MANIFEST: run alameen/dev/app.sh"
  node -e 'const m = require(process.argv[1]);
    const list = process.argv[2] === "views" ? (m.views ?? []) : [...m.objects, ...m.objects.flatMap((o) => o.fields), ...m.fields, ...(m.indexes ?? [])];
    console.log(`array[${list.map((e) => `'"'"'${e.universalIdentifier}'"'"'`).join(",")}]::text[]`);' "$MANIFEST" "$1"
}
# The app's sources: every file git tracks or would track under the app folder, by content, in path order
# (ls-files lists untracked files last, so committing them would otherwise change the hash). A tracked file
# removed from disk is skipped (its absence still changes the hash).
app_src() {
  (cd "$REPO_ROOT" && git ls-files -co --exclude-standard -z -- packages/twenty-apps/alameen | LC_ALL=C sort -z \
    | while IFS= read -r -d '' f; do [ -f "$f" ] && printf '%s\0' "$f"; done \
    | xargs -0 -r sha1sum | sha1sum | cut -d' ' -f1)
}
# Live workspaces without this app at $VERSION, or missing any of its metadata, one id per line. The version
# alone is not proof: a failed upgrade sync leaves core.application at the new version (seen on Twenty 2.9).
behind() {
  local ids; ids="$(manifest_ids schema)" || exit 1
  sql "select w.id from core.workspace w
       where $LIVE
         and (not exists (select 1 from core.application a
                          where a.\"workspaceId\" = w.id and a.\"universalIdentifier\" = '$APP_ID' and a.version = '$VERSION')
              or cardinality($ids) <> (select count(*) from (
                   select \"universalIdentifier\" from core.\"objectMetadata\" where \"workspaceId\" = w.id
                   union all select \"universalIdentifier\" from core.\"fieldMetadata\" where \"workspaceId\" = w.id
                   union all select \"universalIdentifier\" from core.\"indexMetadata\" where \"workspaceId\" = w.id
                 ) present where present.\"universalIdentifier\"::text = any($ids)))
       order by w.id"
}
# Live workspaces missing shipped views, "<workspace id> <count>" per line. A deleted view is the user's choice.
views_missing() {
  local ids; ids="$(manifest_ids views)" || exit 1
  sql "select w.id || ' ' || (cardinality($ids) - (select count(*) from core.view v
                  where v.\"workspaceId\" = w.id and v.\"deletedAt\" is null and v.\"universalIdentifier\"::text = any($ids)))
       from core.workspace w where $LIVE order by w.id" | awk '$2 > 0'
}
# Runs the app's make-it-ours function on a workspace as an upgrade (never the first-install sample removal)
# and prints what it planned (dry run) or wrote, e.g. {"field":1}; {} when the workspace is as wanted.
make_it_ours() { # <workspaceId> dry|apply
  local token; token="$("$DEV_DIR/workspace-key.sh" "$1")" || return 1
  node -e 'const [url, token, uid, version, mode] = process.argv.slice(1);
    const call = (query, variables) => fetch(`${url}/metadata`, { method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }) }).then((r) => r.json());
    (async () => {
      const fns = (await call("{ findManyLogicFunctions { id universalIdentifier } }")).data.findManyLogicFunctions;
      const fn = fns.find((f) => f.universalIdentifier === uid);
      if (!fn) throw new Error("make-it-ours is not installed");
      const payload = { previousVersion: version, dryRun: mode === "dry" };
      const r = (await call("mutation($i: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $i) { data status error } }",
        { i: { id: fn.id, payload } })).data.executeOneLogicFunction;
      if (r.status !== "SUCCESS") throw new Error(JSON.stringify(r.error));
      console.log(JSON.stringify(r.data[mode === "dry" ? "planned" : "written"]));
    })().catch((e) => { console.error(e.message); process.exit(1); });' \
    "http://localhost:$SERVER_PORT" "$token" "$(make_it_ours_uid)" "$VERSION" "$2"
}
make_it_ours_uid() { node -p 'require(process.argv[1]).logicFunctions.find((f) => f.name === "make-it-ours").universalIdentifier' "$MANIFEST"; }
# Live workspaces whose Twenty metadata drifted from src/make-it-ours/state.ts, "<workspace id> <planned writes>" per line.
ours_drift() {
  local id planned
  for id in $(sql "select w.id from core.workspace w where $LIVE order by w.id"); do
    planned="$(make_it_ours "$id" dry)" || { echo "$id unreadable"; continue; }
    [ "$planned" = "{}" ] || echo "$id $planned"
  done
}
check() {
  local ws drift stale=0; ws="$(behind)"
  if [ "$(cat "$RUN_DIR/app.src" 2>/dev/null)" != "$(app_src)" ]; then
    echo "STALE alameen app: its sources changed since the last build, so this check read an old manifest"
    stale=1
  fi
  if [ -n "$ws" ]; then
    for id in $ws; do echo "MISSING alameen app $VERSION (or an object, field or index of it) on workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'"))"; done
    echo "fix: alameen/dev/app.sh"
    return 1
  fi
  if [ "$stale" = 1 ]; then echo "fix: alameen/dev/app.sh"; return 1; fi
  drift="$(ours_drift)"
  if [ -n "$drift" ]; then
    echo "$drift" | while read -r id planned; do echo "DRIFT workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'")): make-it-ours would write $planned"; done
    echo "fix: alameen/dev/app.sh"
    return 1
  fi
  # The app's cron jobs run only while Twenty's per-minute logic-function trigger is scheduled (up.sh does it).
  if [ "$(dc exec -T redis redis-cli exists bull:cron-queue:repeat:CronTriggerCronJob | tr -d '\r')" != 1 ]; then
    echo "MISSING Twenty's logic-function cron trigger: the app's jobs never run"
    echo "fix: alameen/dev/up.sh"
    return 1
  fi
  views_missing | while read -r id n; do echo "WARN workspace $id lacks $n shipped view(s), deleted by a user: left alone"; done
  echo "ok   alameen app $VERSION with all its objects, fields and indexes, and Twenty's own metadata as make-it-ours wants it, on all $(sql "select count(*) from core.workspace w where $LIVE") workspaces that hold records"
}
# semver_cmp a b prints -1, 0 or 1 (plain x.y.z versions only).
semver_cmp() {
  node -e 'const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number));
    const d = a.map((x, i) => x - b[i]).find((x) => x !== 0) ?? 0; console.log(Math.sign(d));' "$1" "$2"
}

if [ "${1:-}" = "--check" ]; then check; exit; fi

[ -d "$APP_DIR/node_modules" ] || { log "installing app dependencies"; (cd "$APP_DIR" && yarn install --immutable >"$RUN_DIR/app-yarn.log" 2>&1) || die "yarn install failed (log: $RUN_DIR/app-yarn.log)"; }

APP_SRC="$(app_src)"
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
# An install runs make-it-ours, but a change made by hand afterwards stays until the next version: fix it here.
while read -r id planned; do
  log "make-it-ours on workspace $id: $planned"
  make_it_ours "$id" apply >/dev/null || die "make-it-ours failed on workspace $id"
done < <(ours_drift)
check
