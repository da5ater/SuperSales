#!/usr/bin/env bash
# The lever for the alameen Twenty app (packages/twenty-apps/alameen): brings every workspace to the
# app built from this checkout. Each step reads current state first, so a rerun changes nothing.
# Versions (app-version.mjs): package.json carries the released version and only the release bumps it. A dev
# stack whose app changed since its last publish publishes a derived x.y.z-dev.N above it on its own, so a
# feature branch never touches the version. Native mode (the box, the desktop shell) takes released versions only.
#   app.sh          build; publish when the app or its version changed; flag it pre-installed; install it on
#                   workspaces that lack this version; trash Twenty's sample workflow; fix make-it-ours drift;
#                   then --check
#   app.sh --check  read-only (no API key made, nothing written): exit 1 and name each workspace (active or
#                   suspended, with a schema) without this version or missing an object, field or index of it,
#                   or whose Twenty objects, fields, cards or menu drifted from src/make-it-ours/state.ts; exit 1
#                   when the app sources changed since the last build or that build is not the one published.
#                   Only warnings, never a failure: a view a user deleted, Twenty's sample records still live,
#                   and a workspace with no API key, whose drift is then not checked (app.sh makes it a key).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
ensure_dirs

APP_DIR="$REPO_ROOT/packages/twenty-apps/alameen"
APP_ID="$(grep -oE "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" "$APP_DIR/src/ids.ts" | head -1)"
BASE_VERSION="$(node -p "require('$APP_DIR/package.json').version")"
VERSION_MODE=derive; native && VERSION_MODE=strict

sql() { dev_sql "$1"; }
# Workspaces that hold records: active or suspended, with a schema. A workspace whose sign-up never finished
# activation has no schema and no metadata, and nothing can be installed there.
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
# A workspace's API-key JWT. `mint` makes the workspace a dev key when it has none (workspace-key.sh, which
# also clears the server's key cache in Redis); `read` only signs a key that exists, and prints nothing without one.
ws_token() { # <workspaceId> read|mint
  if [ "$2" = mint ]; then "$DEV_DIR/workspace-key.sh" "$1"; return; fi
  local key; key="$(workspace_key_id "$1")" || return 1
  [ -z "$key" ] || node "$DEV_DIR/api-key.mjs" "$1" "$key"
}
# Runs the app's make-it-ours function on a workspace as an upgrade and prints what it planned (dry run) or
# wrote, e.g. {"field":1}; {} when the workspace is as wanted. Its sample-record removal is not counted here.
make_it_ours() { # <workspaceId> <token> dry|apply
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
    "http://localhost:$SERVER_PORT" "$2" "$(make_it_ours_uid)" "$VERSION" "$3"
}
make_it_ours_uid() { node -p 'require(process.argv[1]).logicFunctions.find((f) => f.name === "make-it-ours").universalIdentifier' "$MANIFEST"; }
# Live workspaces whose Twenty metadata drifted from src/make-it-ours/state.ts, "<workspace id> <planned writes>"
# per line; "<workspace id> no-key" for one without an API key when only reading.
ours_drift() { # read|mint
  local id token planned
  for id in $(sql "select w.id from core.workspace w where $LIVE order by w.id"); do
    token="$(ws_token "$id" "$1")" || { echo "$id unreadable"; continue; }
    [ -n "$token" ] || { echo "$id no-key"; continue; }
    planned="$(make_it_ours "$id" "$token" dry)" || { echo "$id unreadable"; continue; }
    [ "$planned" = "{}" ] || echo "$id $planned"
  done
}
# Twenty's sample records (src/make-it-ours/prefill.ts) still live, "<workspace id> <object> <n>, ..." per line.
# Read straight from each workspace's schema.
PREFILL_TS="$APP_DIR/src/make-it-ours/prefill.ts"
prefill_live() {
  local counts schema id
  # One "select '<object>', count(*) ..." per object, unioned, with SCHEMA standing for the workspace's schema.
  counts="$(node -e 'const src = require("fs").readFileSync(process.argv[1], "utf8");
    const table = { companies: "company", people: "person", opportunities: "opportunity", dashboards: "dashboard" };
    const block = src.slice(src.indexOf("export const PREFILL = {"), src.indexOf("} as const;"));
    const lists = [...block.matchAll(/(\w+): \[([^\]]*)\]/g)].map(([, k, ids]) => [k, table[k], ids.match(/[0-9a-f-]{36}/g)]);
    lists.push(["workflow", "workflow", [src.match(/PREFILL_WORKFLOW = .([0-9a-f-]{36})/)[1]]]);
    if (lists.length !== 5 || lists.some(([, t, ids]) => !t || !ids)) throw new Error("cannot read the ids in prefill.ts");
    console.log(lists.map(([k, t, ids]) => `select '"'"'${k}'"'"' o, count(*) n from SCHEMA.${t} where "deletedAt" is null and id = any(array[${ids.map((i) => `'"'"'${i}'"'"'`).join(",")}]::uuid[])`).join(" union all "));' "$PREFILL_TS")" || return 1
  sql "select w.id || ' ' || w.\"databaseSchema\" from core.workspace w where $LIVE order by w.id" | while read -r id schema; do
    sql "select string_agg(o || ' ' || n, ', ') from (${counts//SCHEMA/\"$schema\"}) x where n > 0" | sed -n "s/^\(..*\)$/$id \1/p"
  done
}
# Trashes Twenty's sample workflow (PREFILL_WORKFLOW in prefill.ts) where it is still Twenty's: the fixed id,
# created and last updated by SYSTEM. Through the API, so Twenty deactivates its versions and its trigger stops.
# Prints what it did; nothing when there is no such workflow (already trashed, or none).
trash_sample_workflow() { # <workspaceId> <token>
  node -e 'const [url, token, id] = process.argv.slice(1);
    const call = async (query) => { const r = await (await fetch(`${url}/graphql`, { method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query }) })).json();
      if (r.errors?.length) throw new Error(JSON.stringify(r.errors)); return r.data; };
    (async () => {
      const [wf] = (await call(`{ workflows(filter: { id: { eq: "${id}" } }) { edges { node { name createdBy { source } updatedBy { source } } } } }`)).workflows.edges.map((e) => e.node);
      if (!wf) return;
      if (wf.createdBy.source !== "SYSTEM" || wf.updatedBy.source !== "SYSTEM") return console.log(`kept the sample workflow "${wf.name}": a person changed it`);
      const gone = (await call(`mutation { deleteWorkflows(filter: { id: { in: ["${id}"] },
        createdBy: { source: { eq: SYSTEM } }, updatedBy: { source: { eq: SYSTEM } } }) { id } }`)).deleteWorkflows;
      console.log(gone.length ? `trashed the sample workflow "${wf.name}"` : `kept the sample workflow "${wf.name}": changed while trashing`);
    })().catch((e) => { console.error(e.message); process.exit(1); });' \
    "http://localhost:$SERVER_PORT" "$2" "$(node -e 'console.log(require("fs").readFileSync(process.argv[1], "utf8").match(/PREFILL_WORKFLOW = .([0-9a-f-]{36})/)[1])' "$PREFILL_TS")"
}
check() {
  local ws drift nokey stale=0; ws="$(behind)"
  if [ "$(cat "$RUN_DIR/app.src" 2>/dev/null)" != "$(app_src)" ]; then
    echo "STALE alameen app: its sources changed since the last build, so this check read an old manifest"
    stale=1
  fi
  if [ -f "$MANIFEST" ] && [ -f "$RUN_DIR/app-$VERSION.manifest" ] && [ "$(cat "$RUN_DIR/app-$VERSION.manifest")" != "$(sha1sum "$MANIFEST" | cut -d' ' -f1)" ]; then
    echo "STALE alameen app: the last build is not the one published as $VERSION"
    stale=1
  fi
  if [ -n "$ws" ]; then
    for id in $ws; do echo "MISSING alameen app $VERSION (or an object, field or index of it) on workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'"))"; done
    echo "fix: alameen/dev/app.sh"
    return 1
  fi
  if [ "$stale" = 1 ]; then echo "fix: alameen/dev/app.sh"; return 1; fi
  drift="$(ours_drift read)"
  # A workspace without an API key cannot be read through the API, and --check makes none: a warning, not a
  # failure, since nothing is known to be wrong there. app.sh makes the key and checks it.
  echo "$drift" | awk '$2 == "no-key" { print $1 }' | while read -r id; do
    echo "WARN workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'")): no key, make-it-ours drift not checked (alameen/dev/app.sh makes one)"
  done
  nokey="$(echo "$drift" | awk '$2 == "no-key"' | wc -l)"
  drift="$(echo "$drift" | awk 'NF && $2 != "no-key"')"
  if [ -n "$drift" ]; then
    echo "$drift" | while read -r id planned; do echo "DRIFT workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'")): make-it-ours would write $planned"; done
    echo "fix: alameen/dev/app.sh"
    return 1
  fi
  # The app's cron jobs run only while Twenty's per-minute logic-function trigger is scheduled (up.sh does it).
  if [ "$(dev_redis exists bull:cron-queue:repeat:CronTriggerCronJob | tr -d '\r')" != 1 ]; then
    echo "MISSING Twenty's logic-function cron trigger: the app's jobs never run"
    echo "fix: alameen/dev/up.sh"
    return 1
  fi
  views_missing | while read -r id n; do echo "WARN workspace $id lacks $n shipped view(s), deleted by a user: left alone"; done
  # make-it-ours trashes the samples only in a workspace's first hour, app.sh the workflow on every run: one
  # still live is one a person kept or restored, or a removal that failed.
  prefill_live | while read -r id rest; do
    echo "WARN workspace $id ($(sql "select \"displayName\" from core.workspace where id = '$id'")) still has Twenty's sample records: $rest"
  done
  echo "ok   alameen app $VERSION with all its objects, fields and indexes, and Twenty's own metadata as make-it-ours wants it, on all $(sql "select count(*) from core.workspace w where $LIVE") workspaces that hold records$([ "$nokey" = 0 ] || echo " (metadata not checked on $nokey: no key)")"
}
PUBLISHED="$(sql "select coalesce(\"latestAvailableVersion\", '') from core.\"applicationRegistration\" where \"universalIdentifier\" = '$APP_ID'")"
# pick_version <same|changed|unknown> prints "<version> <publish|keep>" (app-version.mjs), or fails with its reason.
pick_version() {
  node "$DEV_DIR/app-version.mjs" "$BASE_VERSION" "$PUBLISHED" "$1" "$VERSION_MODE" || { echo "FAIL: alameen app version, see above" >&2; return 1; }
}

if [ "${1:-}" = "--check" ]; then
  # The version workspaces should hold: the published one, unless package.json moved past it.
  picked="$(pick_version same)" || exit 1
  read -r VERSION _ <<<"$picked"
  check; exit
fi

[ -d "$APP_DIR/node_modules" ] || { log "installing app dependencies"; (cd "$APP_DIR" && yarn install --immutable >"$RUN_DIR/app-yarn.log" 2>&1) || die "yarn install failed (log: $RUN_DIR/app-yarn.log)"; }

APP_SRC="$(app_src)"
TARBALL="$APP_DIR/.twenty/output/alameen-$BASE_VERSION.tgz"
if [ "$(cat "$RUN_DIR/app.src" 2>/dev/null)" = "$APP_SRC" ] && [ -f "$TARBALL" ] && [ -f "$MANIFEST" ]; then
  log "alameen app build is current"
else
  log "building alameen app"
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

# What this stack published last, as the build it was: "same" as now, "changed", or "unknown" without a record.
PUBLISHED_BUILD=unknown
if [ -n "$PUBLISHED" ] && [ -f "$RUN_DIR/app-$PUBLISHED.manifest" ]; then
  PUBLISHED_BUILD=changed; [ "$(cat "$RUN_DIR/app-$PUBLISHED.manifest")" = "$MANIFEST_HASH" ] && PUBLISHED_BUILD=same
fi
picked="$(pick_version "$PUBLISHED_BUILD")" || exit 1
read -r VERSION ACTION <<<"$picked"
if [ "$ACTION" = keep ]; then
  log "version $VERSION is already published"
else
  if [ "$VERSION" != "$BASE_VERSION" ]; then
    # The server reads the version from the tarball's package.json: repack the build with the derived one.
    stage="$(mktemp -d)"
    tar -xzf "$TARBALL" -C "$stage"
    node -e 'const fs = require("fs"); const [file, version] = process.argv.slice(1);
      const pkg = JSON.parse(fs.readFileSync(file, "utf8")); pkg.version = version;
      fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");' "$stage/package/package.json" "$VERSION"
    TARBALL="$APP_DIR/.twenty/output/alameen-$VERSION.tgz"
    tar -czf "$TARBALL" -C "$stage" --owner=0 --group=0 --numeric-owner package
    rm -rf "$stage"
  fi
  log "publishing $VERSION (registered: ${PUBLISHED:-none})"
  # Our workspace owns the registration: the tarball is uploaded into it.
  OWNER_WORKSPACE="$(dev_workspace_id ours)"
  [ -n "$OWNER_WORKSPACE" ] || die "no workspace عقارات الأمين to publish from: run alameen/dev/up.sh"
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
  PUBLISHED_AT="$(date +%s)"
fi

# No API sets isPreInstalled. With it, Twenty installs the app on every workspace created from now on.
flagged="$(sql "update core.\"applicationRegistration\" set \"isPreInstalled\" = true
                where \"universalIdentifier\" = '$APP_ID' and not \"isPreInstalled\" returning id")"
[ -n "$flagged" ] && log "flagged the app pre-installed for new workspaces"

# Twenty's backfill logs an error for every workspace already at the version, so only pass the ones behind.
ws="$(behind)"
if [ -n "$ws" ]; then
  # The install's post-install hook calls the running server with a token for the new application, and the
  # server looks the application up in its workspace cache, which it memoizes per process for 10 s
  # (MEMOIZER_TTL_MS, workspace-cache.service.ts) without seeing the install command's invalidation. Publishing
  # just read the owner workspace through the server, so an install inside that window fails with "Application
  # not found" there. Wait the window out.
  if [ -n "${PUBLISHED_AT:-}" ]; then
    left=$((PUBLISHED_AT + 11 - $(date +%s)))
    [ "$left" -le 0 ] || sleep "$left"
  fi
  log "installing $VERSION on $(echo "$ws" | wc -l) workspace(s)"
  args=(); for id in $ws; do args+=(-w "$id"); done
  twenty_command install-pre-installed-apps "${args[@]}" >"$RUN_DIR/app-install.log" 2>&1 \
    || { tail -n 30 "$RUN_DIR/app-install.log" >&2; die "install-pre-installed-apps failed (log: $RUN_DIR/app-install.log)"; }
  # The service swallows per-app failures: read them from the log.
  if grep -q "Failed to install" "$RUN_DIR/app-install.log"; then
    grep "Failed to install" "$RUN_DIR/app-install.log" | sed 's/\x1b\[[0-9;]*m//g' | head -n 5 >&2
    # The server lists what the manifest sync refused (one line per entity, at most 20 per workspace).
    grep "Install validation failure" "$RUN_DIR/app-install.log" | sed 's/\x1b\[[0-9;]*m//g; s/.*Install validation failure: //' | sort -u | head -n 20 >&2
    die "install failed on some workspace (log: $RUN_DIR/app-install.log). A failed upgrade still records the version: fix the app and rerun (a dev stack publishes the next dev version on its own)"
  fi
else
  log "every workspace already has $VERSION"
fi
# Twenty's sample workflow goes here, not in make-it-ours: the app role does not hold WORKFLOWS.
for id in $(sql "select w.id from core.workspace w where $LIVE order by w.id"); do
  token="$(ws_token "$id" mint)"
  did="$(retry_transient "trashing the sample workflow on workspace $id" "$RUN_DIR/trash-workflow.log" trash_sample_workflow "$id" "$token")" \
    || { cat "$RUN_DIR/trash-workflow.log" >&2; die "trashing the sample workflow failed on workspace $id"; }
  [ -z "$did" ] || log "workspace $id: $did"
done
# An install runs make-it-ours, but a change made by hand afterwards stays until the next version: fix it here.
while read -r id planned; do
  log "make-it-ours on workspace $id: $planned"
  make_it_ours "$id" "$(ws_token "$id" mint)" apply >/dev/null || die "make-it-ours failed on workspace $id"
done < <(ours_drift mint)
check
