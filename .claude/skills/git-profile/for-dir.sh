#!/usr/bin/env bash
# Print the git profile (work|personal) of the autopilot project that owns a folder: for-dir.sh [dir]
# Exit 1 and print nothing when no project settings file claims the folder.
set -euo pipefail
here=$(realpath "${1:-$PWD}")
best=""; bestlen=0
for f in ~/.claude/skills/autopilot/projects/*.md; do
  dir=$(sed -n 's/^dir:[[:space:]]*//p' "$f" | head -1)
  profile=$(sed -n 's/^profile:[[:space:]]*//p' "$f" | head -1 | awk '{print $1}')
  [ -n "$dir" ] && [ -n "$profile" ] || continue
  dir=$(realpath -m "${dir/#\~/$HOME}")
  case "$here/" in
    "$dir"/*) [ ${#dir} -gt $bestlen ] && { best=$profile; bestlen=${#dir}; } ;;
  esac
done
[ -n "$best" ] || exit 1
echo "$best"
