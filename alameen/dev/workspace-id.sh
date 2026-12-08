#!/usr/bin/env bash
# Prints the id of a dev workspace: "ours" (عقارات الأمين, Mohamed's) or "test" (the hidden workspace verify's
# boundary step reads). Exit 1 when it does not exist. Usage: workspace-id.sh ours|test
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
case "${1:-}" in ours|test) ;; *) die "usage: workspace-id.sh ours|test";; esac
id="$(dev_workspace_id "$1")"
[ -n "$id" ] || die "no $1 workspace: run alameen/dev/up.sh (on an empty database it creates both)"
echo "$id"
