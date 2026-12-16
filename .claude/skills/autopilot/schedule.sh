#!/usr/bin/env bash
# Install, remove or list hourly autopilot runs.
#   schedule.sh <project>           install (systemd user timer, else crontab)
#   schedule.sh <project> --remove  remove
#   schedule.sh --list              show installed timers and cron lines
set -euo pipefail
SKILL="$HOME/.claude/skills/autopilot"
UNITS="$HOME/.config/systemd/user"
have_systemd() { command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; }

if [ "${1:-}" = "--list" ]; then
  have_systemd && systemctl --user list-timers 'autopilot-*' --all --no-pager
  command -v crontab >/dev/null && { crontab -l 2>/dev/null | grep autopilot || true; }
  exit 0
fi

PROJECT="${1:?usage: schedule.sh <project> [--remove] | --list}"
SETTINGS="$SKILL/projects/$PROJECT.md"
[ -f "$SETTINGS" ] || { echo "no settings: $SETTINGS" >&2; exit 1; }
cronline="0 * * * * $SKILL/run.sh $PROJECT"

if [ "${2:-}" = "--remove" ]; then
  if have_systemd; then
    systemctl --user disable --now "autopilot-$PROJECT.timer" 2>/dev/null || true
    rm -f "$UNITS/autopilot-$PROJECT".{service,timer}
    systemctl --user daemon-reload
  fi
  if command -v crontab >/dev/null; then
    (crontab -l 2>/dev/null | grep -vxF "$cronline" || true) | crontab -
  fi
  echo "removed autopilot schedule for $PROJECT"; exit 0
fi

if sed -n 's/^schedule:[[:space:]]*//p' "$SETTINGS" | grep -q '^manual'; then
  echo "$PROJECT has 'schedule: manual'; set hours in $SETTINGS first (e.g. hourly 08:00–19:59 Africa/Cairo)" >&2; exit 1
fi

if have_systemd; then
  mkdir -p "$UNITS"
  path=$(tr ':' '\n' <<<"$PATH" | grep -v -e '/tmp/' -e 'arg0' | awk '!seen[$0]++' | while read -r d; do [ -d "$d" ] && echo "$d"; done | paste -sd:)
  cat >"$UNITS/autopilot-$PROJECT.service" <<EOF
[Unit]
Description=Autopilot run for $PROJECT

[Service]
Type=oneshot
Environment=PATH=$path
ExecStart=$SKILL/run.sh $PROJECT
EOF
  cat >"$UNITS/autopilot-$PROJECT.timer" <<EOF
[Unit]
Description=Hourly autopilot run for $PROJECT

[Timer]
OnCalendar=hourly
RandomizedDelaySec=60

[Install]
WantedBy=timers.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now "autopilot-$PROJECT.timer"
  echo "installed systemd timer autopilot-$PROJECT.timer (logs: journalctl --user -u autopilot-$PROJECT)"
elif command -v crontab >/dev/null; then
  (crontab -l 2>/dev/null | grep -vxF "$cronline" || true; echo "$cronline") | crontab -
  echo "installed cron line: $cronline"
else
  echo "no systemd user session and no crontab on this machine" >&2; exit 1
fi
