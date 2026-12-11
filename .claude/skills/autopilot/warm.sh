#!/usr/bin/env bash
# warm.sh <warm-checkout> <new-worktree>: give a new worktree its dependencies
# by copy-on-write (btrfs reflink: near-instant, no extra disk; a plain copy elsewhere) from a checkout
# that already installed them, when the lockfiles match. Exits 2 when they
# differ: then install in the worktree under heavy.sh.
set -eu
src=$(cd "$1" && pwd); dst=$(cd "$2" && pwd)
lock=""
for f in yarn.lock pnpm-lock.yaml package-lock.json bun.lock bun.lockb; do
  [ -f "$src/$f" ] && { lock=$f; break; }
done
[ -n "$lock" ] || { echo "warm: no lockfile in $src" >&2; exit 2; }
cmp -s "$src/$lock" "$dst/$lock" || { echo "warm: $lock differs; install instead" >&2; exit 2; }
n=0
while IFS= read -r d; do
  mkdir -p "$dst/$(dirname "$d")"
  rm -rf "$dst/$d"
  cp -a --reflink=auto "$src/$d" "$dst/$d"
  n=$((n+1))
done < <(cd "$src" && find . -name node_modules -type d -prune -print)
[ -f "$src/.yarn/install-state.gz" ] && { mkdir -p "$dst/.yarn"; cp -a --reflink=auto "$src/.yarn/install-state.gz" "$dst/.yarn/"; }
echo "warm: reflinked $n node_modules folders from $src ($lock matches)"
