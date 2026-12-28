#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
if native || [ -f "$DEV_DIR/.env" ]; then load_env; fi
for name in server front; do
  stamp="$(src_stamp "$name")"
  entry="$BUILD_CACHE/$name/$stamp"
  if build_proof "$name" check "$REPO_ROOT" "$stamp" "$RUN_DIR/$name.stamp" >/dev/null; then
    action=reuse
  elif build_proof "$name" check "$entry/files" "$stamp" "$entry/proof" >/dev/null; then
    action=restore
  else
    action=fetch-or-build
  fi
  echo "$name $action $stamp"
done
