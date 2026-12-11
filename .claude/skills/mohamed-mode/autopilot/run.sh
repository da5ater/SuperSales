#!/usr/bin/env bash
# One unattended autopilot pass for a project: run.sh [project]  (default: lms)
# Runs only inside the project's `schedule` window, one run at a time.
# FORCE=1 ignores the schedule; DRY_RUN=1 prints the claude command instead of running it.
set -u
PROJECT="${1:-lms}"
SKILL="$HOME/.claude/skills/autopilot"
SETTINGS="$SKILL/projects/$PROJECT.md"
[ -f "$SETTINGS" ] || { echo "no settings: $SETTINGS" >&2; exit 1; }
setting() { sed -n "s/^$1:[[:space:]]*//p" "$SETTINGS" | head -1; }

STATE=$(setting state | sed "s#^~#$HOME#")
STATE="${STATE:-$HOME/.claude/orchestrate/$PROJECT}"
DIR=$(setting dir)
PROFILE=$(setting profile)
SCHEDULE=$(setting schedule)

# Schedule: "manual", or "hourly HH:MM–HH:MM Area/City". Default 08:00–19:59 Africa/Cairo.
if [ -z "${FORCE:-}" ]; then
  case "$SCHEDULE" in manual*|"") echo "$PROJECT: schedule is manual; FORCE=1 to run anyway" >&2; exit 0 ;; esac
  read -r from to < <(grep -oE '[0-9]{2}:[0-9]{2}' <<<"$SCHEDULE" | cut -c1-2 | sed 's/^0//' | tr '\n' ' ')
  tz=$(grep -oE '[A-Za-z_]+/[A-Za-z_]+' <<<"$SCHEDULE" | head -1)
  from=${from:-8}; to=${to:-19}; tz=${tz:-Africa/Cairo}
  hour=$(TZ=$tz date +%H); hour=${hour#0}
  if [ "$hour" -lt "$from" ] || [ "$hour" -gt "$to" ]; then exit 0; fi
fi

mkdir -p "$STATE/logs"
exec 9>"$STATE/run.lock"
flock -n 9 || { echo "$PROJECT: a run is already going" >&2; exit 0; }

set +u; source "$HOME/.profile" 2>/dev/null; set -u
cd "$DIR" || { echo "no dir: $DIR" >&2; exit 1; }

# Identity for this run only, so the global gh account and git identity stay as the user left them.
case "$PROFILE" in
  work) gh_user=5ater-codes; gitcfg=dopay ;;
  personal) gh_user=da5ater; gitcfg=personal ;;
  *) echo "$PROJECT: profile must be work or personal, got '$PROFILE'" >&2; exit 1 ;;
esac
GH_TOKEN=$(gh auth token --hostname github.com --user "$gh_user") || { echo "no gh token for $gh_user" >&2; exit 1; }
export GH_TOKEN
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=include.path GIT_CONFIG_VALUE_0="$HOME/.gitconfig-$gitcfg"

# Never message anyone or drive the user's Chrome from an unattended run.
deny=(
  mcp__claude_ai_Slack__slack_send_message mcp__claude_ai_Slack__slack_send_message_draft
  mcp__claude_ai_Slack__slack_schedule_message mcp__claude_ai_Slack__slack_add_reaction
  mcp__claude_ai_Slack__slack_create_conversation mcp__claude_ai_Slack__slack_create_canvas
  mcp__claude_ai_Slack__slack_update_canvas mcp__claude_ai_Slack__slack_create_list
  mcp__claude_ai_Slack__slack_update_list mcp__claude_ai_Slack__slack_add_list_record
  mcp__claude_ai_Slack__slack_update_list_record mcp__claude_ai_Slack__slack_add_list_comment
  mcp__claude_ai_Slack__slack_update_list_comment mcp__claude_ai_Slack__slack_complete_file_upload
  mcp__claude_ai_Slack__slack_get_file_upload_url
  mcp__claude_ai_Gmail mcp__claude_ai_Google_Calendar mcp__claude-in-chrome
)
prompt="Scheduled autopilot run for project '$PROJECT'. Load the autopilot skill (~/.claude/skills/autopilot/SKILL.md), read $SETTINGS, and follow its 'Scheduled runs' section. The $PROFILE git and gh identity is already set for this run; do not run git-profile. State is in $STATE."

if [ -n "${DRY_RUN:-}" ]; then
  echo "dir:     $DIR"
  echo "gh:      $gh_user (token set: ${GH_TOKEN:+yes})"
  echo "git:     $(git config --includes user.name) <$(git config --includes user.email)>"
  echo "prompt:  $prompt"
  echo "deny:    ${#deny[@]} tools"
  exit 0
fi

log="$STATE/logs/$(date +%Y-%m-%d_%H%M).log"
find "$STATE/logs" -name '*.log' -mtime +14 -delete
claude -p "$prompt" --dangerously-skip-permissions --output-format text \
  --disallowedTools "${deny[@]}" </dev/null >"$log" 2>&1
