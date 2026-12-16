#!/usr/bin/env bash
# Run from a project that carries the baseline when the machine has no full install (a cloud session, a clean laptop):
# points the home paths the skills use at the project's copies. Never replaces anything that already exists.
B="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"; P="$(cd "$B/../.." && pwd)"
mkdir -p ~/.agents ~/.claude/skills
link() { [ -e "$2" ] || [ -L "$2" ] || ln -s "$1" "$2"; }
link "$B/playbooks" ~/.agents/playbooks
link "$B/pstack-models.md" ~/.claude/pstack-models.md
while read -r n; do [ -n "$n" ] && [ -d "$P/.claude/skills/$n" ] && link "$P/.claude/skills/$n" ~/.claude/skills/$n; done < "$B/core-skills.txt"
echo "home links: ready (playbooks, model sheet, core skills)"
