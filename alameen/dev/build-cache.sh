# Shared build cache, sourced by lib.sh. One entry per package and source stamp:
#   $ALAMEEN_BUILD_CACHE/<server|front>/<stamp>/     (default ~/.cache/alameen-builds)
# holding every path build-outputs.mjs lists (the build's own output plus the dist folders of the projects it
# builds first), laid out as in the repo, and a receipt binding their paths and contents to the input key. Every worktree on this machine shares
# the cache, so two worktrees whose source stamps match build once.
#
# Locking: one lock file per entry (<stamp>.lock). Storing takes it exclusive, restoring takes it shared, pruning
# takes it exclusive without waiting and skips a busy entry. An entry only ever appears by renaming a finished
# temp directory, so a reader never sees half of one.
BUILD_CACHE="${ALAMEEN_BUILD_CACHE:-$HOME/.cache/alameen-builds}"
BUILD_CACHE_KEEP=3

# cache_restore <name> <stamp>: copy a stored build into the repo, fetching it from CI first when this machine has
# none. Returns 1 on a miss.
cache_restore() {
  local name="$1" stamp="$2" dir="$BUILD_CACHE/$1/$2" fd rc=1 p tmp paths
  [ -d "$dir" ] || cache_fetch "$name" "$stamp" || return 1
  exec {fd}>>"$dir.lock" && flock -s "$fd" || return 1
  if paths="$(build_proof "$name" check "$dir/files" "$stamp" "$dir/proof")"; then
    rc=0
    while IFS= read -r p; do
      [ -n "$p" ] || continue
      mkdir -p "$(dirname "$REPO_ROOT/$p")"
      tmp="$REPO_ROOT/$p.reuse-$$"
      rm -rf "$tmp"
      cp -a --reflink=auto "$dir/files/$p" "$tmp" && rm -rf "$REPO_ROOT/$p" && mv "$tmp" "$REPO_ROOT/$p" || { rc=1; break; }
    done <<<"$paths"
    if [ "$rc" = 0 ]; then
      cp "$dir/proof" "$RUN_DIR/$name.stamp" && touch "$dir" || rc=1
    fi
  fi
  exec {fd}>&-
  return $rc
}

# cache_fetch <name> <stamp>: on a miss, download the entry CI's "Shared builds" workflow published for this stamp
# (an artifact build-<name>-<stamp> holding this cache's own entry layout) with the gh token. Cloud sessions are
# fresh machines, so without it each one rebuilt Twenty (~10 min per package). Only artifacts from develop runs
# are trusted (ALAMEEN_BUILD_BRANCH names another, for testing the workflow on a branch). ALAMEEN_BUILD_FETCH=0
# turns it off; any failure is a plain miss and the caller builds.
BUILD_REPO="${ALAMEEN_BUILD_REPO:-da5ater/alameen}"
BUILD_BRANCH="${ALAMEEN_BUILD_BRANCH:-develop}"
cache_fetch() {
  local name="$1" stamp="$2" base="$BUILD_CACHE/$1" id tmp fd
  [ "${ALAMEEN_BUILD_FETCH:-1}" != 0 ] && command -v gh >/dev/null && command -v unzip >/dev/null || return 1
  [[ "$BUILD_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]] || return 1
  id="$(gh api "repos/$BUILD_REPO/actions/artifacts?name=build-$name-$stamp&per_page=20" \
    --jq "[.artifacts[] | select(.expired == false and .workflow_run.head_branch == \"$BUILD_BRANCH\")][0].id // empty" 2>/dev/null)"
  [ -n "$id" ] || return 1
  log "fetching $name build $stamp from CI (artifact $id)"
  mkdir -p "$base"
  tmp="$base/.tmp-$stamp-$$"
  rm -rf "$tmp"; mkdir -p "$tmp"
  if gh api "repos/$BUILD_REPO/actions/artifacts/$id/zip" >"$tmp.zip" 2>/dev/null \
     && unzip -p "$tmp.zip" build.tar.gz | tar -xz --no-same-owner -C "$tmp" && [ -f "$tmp/proof" ] && [ -d "$tmp/files" ]; then
    rm -f "$tmp.zip"
    exec {fd}>>"$base/$stamp.lock" && flock -x "$fd" || { rm -rf "$tmp"; return 1; }
    [ -d "$base/$stamp" ] || mv "$tmp" "$base/$stamp"
    rm -rf "$tmp"; exec {fd}>&-
    return 0
  fi
  rm -rf "$tmp" "$tmp.zip"
  log "build cache: fetching the $name build from CI failed, building it"
  return 1
}

# cache_store <name> <nx-project> <stamp> <main-output>: copy the build the repo holds now into the cache, then prune.
cache_store() {
  local name="$1" project="$2" stamp="$3" main="${4#"$REPO_ROOT"/}" base="$BUILD_CACHE/$1" fd tmp paths dir
  dir="$base/$stamp"
  [ "$(src_stamp "$name")" = "$stamp" ] || die "inputs changed while building $name"
  mkdir -p "$base"
  paths="$(node "$DEV_DIR/build-outputs.mjs" "$REPO_ROOT" "$project")" || { log "build cache: could not list $name outputs, not storing"; return 0; }
  [ -n "$paths" ] || { log "build cache: $name build left no outputs, not storing"; return 0; }
  printf '%s\n' "$paths" | build_proof "$name" save "$REPO_ROOT" "$stamp" "$RUN_DIR/$name.stamp" \
    || { log "build cache: could not verify $name outputs, not storing"; return 0; }
  exec {fd}>>"$dir.lock" && flock -x "$fd" || return 0
  # A build just ran, so it replaces any entry with this stamp (that is what --rebuild asks for).
  tmp="$base/.tmp-$stamp-$$"
  rm -rf "$tmp"; mkdir -p "$tmp/files"
  if (cd "$REPO_ROOT" && printf '%s\n' "$paths" | xargs -d '\n' cp -a --reflink=auto --parents -t "$tmp/files"); then
    [ -e "$tmp/files/$main" ] || { rm -rf "$tmp"; log "build cache: the $name build left no $main, not storing"; exec {fd}>&-; return 0; }
    cp "$RUN_DIR/$name.stamp" "$tmp/proof"
    rm -rf "$dir"; mv "$tmp" "$dir"
    log "stored $name build $stamp in $base"
  else
    rm -rf "$tmp"; log "build cache: copying the $name build failed, not storing"
  fi
  exec {fd}>&-
  cache_prune "$name"
}

# cache_prune <name>: keep the newest $BUILD_CACHE_KEEP entries (restoring touches an entry), drop older ones
# that nobody is using, and temp directories left by a crashed store.
cache_prune() {
  local base="$BUILD_CACHE/$1" e fd n=0
  find "$base" -maxdepth 1 -name '.tmp-*' -mmin +1440 -exec rm -rf {} + 2>/dev/null || true
  while IFS= read -r e; do
    n=$((n + 1)); [ "$n" -gt "$BUILD_CACHE_KEEP" ] || continue
    exec {fd}>>"$e.lock" && { flock -xn "$fd" || { exec {fd}>&-; continue; }; } || continue
    rm -rf "$e"; rm -f "$e.lock"
    exec {fd}>&-
  done < <(find "$base" -mindepth 1 -maxdepth 1 -type d ! -name '.tmp-*' -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2-)
}
