#!/usr/bin/env bash
# Switch git identity and gh account together: switch.sh {work|personal}
set -euo pipefail
case "${1:-}" in
  work|dopay) profile=dopay; user=5ater-codes ;;
  personal) profile=personal; user=da5ater ;;
  *) echo "Usage: $0 {work|personal}" >&2; exit 2 ;;
esac

if [ -f ~/.gitconfig-$profile ]; then
  git config --global --unset-all include.path 2>/dev/null || true
  git config --global --add include.path "~/.gitconfig-$profile"
else
  echo "No ~/.gitconfig-$profile on this machine; git identity left as is." >&2
fi

gh auth switch --hostname github.com --user "$user"
echo "git: $(git config --global --includes user.name) <$(git config --global --includes user.email)>"
echo "gh:  $user"
