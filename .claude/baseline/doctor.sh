#!/usr/bin/env bash
# Per agent: what is expected, what is present, what is stale or missing. Exit 1 on any gap. Honors $HOME.
# ok = as expected; MISS = expected and absent; STALE = present but wrong or left over; skip = cannot check here.
set -uo pipefail
SELF="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
# Two places this file runs: in the claude-config checkout (full install) and, as a copy, in a project repo that carries
# the baseline (.claude/baseline/doctor.sh). The copy has no repo beside it, so it checks the baseline alone. Either way
# the first lines say which of the two this machine has.
if [ ! -f "$SELF/bootstrap.sh" ]; then
  P="$(cd "$SELF/../.." && pwd)"; BAD=0; MF="$SELF/MANIFEST"
  g_ok() { printf '  ok     %s\n' "$*"; }; g_miss() { printf '  MISS   %s\n' "$*"; BAD=$((BAD+1)); }; g_stale() { printf '  STALE  %s\n' "$*"; BAD=$((BAD+1)); }
  g_skip() { printf '  skip   %s\n' "$*"; }
  FULL=""; for d in "${CONFIG_DIR:-}" "$HOME/claude-config"; do [ -n "$d" ] && [ -x "$d/bootstrap.sh" ] && { FULL="$d"; break; }; done
  if [ -z "$FULL" ] && [ -L "$HOME/.claude/CLAUDE.md" ]; then t="$(dirname "$(readlink -f "$HOME/.claude/CLAUDE.md")")"; [ -x "$t/bootstrap.sh" ] && FULL="$t"; fi
  where=laptop; [ "${CLAUDE_CODE_REMOTE:-}" = true ] && where=cloud
  printf 'doctor (baseline copy) in %s, project %s, %s\n' "$where" "$P" "$(date -u +%FT%TZ)"
  if [ -n "$FULL" ]; then echo "install: FULL (claude-config at $FULL) and BASELINE (this project)"; else echo "install: BASELINE only (no claude-config checkout on this machine)"; fi
  printf 'agents on PATH: '; for a in claude codex t3; do command -v $a >/dev/null && printf '%s ' $a; done; echo
  printf 'HOME=%s user=%s CLAUDE_CODE_REMOTE=%s CONFIG_TOKEN=%s\n' "$HOME" "$(id -un)" "${CLAUDE_CODE_REMOTE:-unset}" "$([ -n "${CONFIG_TOKEN:-}" ] && echo set || echo unset)"
  echo; echo "== Baseline in this project"
  if [ ! -f "$MF" ]; then g_miss "$SELF/MANIFEST (the baseline was never generated here; run claude-config/bin/baseline.sh $P)"
  else
    echo "  baseline id: $(sed -n 's/^id //p' "$MF"), project settings: $(sed -n 's/^project //p' "$MF")"
    BEGIN='<!-- BEGIN claude-config baseline (generated; edit ~/claude-config, not this block) -->'; END='<!-- END claude-config baseline -->'
    blk() { awk -v b="$BEGIN" -v e="$END" 'index($0,b){p=1;next} index($0,e){p=0} p' "$1" 2>/dev/null | sha256sum | cut -d' ' -f1; }
    while IFS=$'\t' read -r kind a b; do case "$kind" in
      block) if [ ! -f "$P/$a" ]; then g_miss "$a"; elif [ "$(blk "$P/$a")" = "$b" ]; then g_ok "$a managed block matches"; else g_stale "$a managed block was edited or is old"; fi ;;
      link) if [ "$(readlink "$P/$a" 2>/dev/null)" = "$b" ]; then g_ok "$a -> $b (Codex reads it)"; else g_miss "$a link to $b"; fi ;;
      file) if [ ! -f "$P/$a" ]; then g_miss "$a"; elif [ "$(tr -d '\r' < "$P/$a" | sha256sum | cut -d' ' -f1)" != "$b" ]; then g_stale "$a differs from the baseline"; fi ;;
    esac; done < "$MF"
    nf=$(grep -c '^file' "$MF"); [ $BAD -eq 0 ] && g_ok "$nf baseline files match their hashes"
    ns=$(ls "$P/.claude/skills" 2>/dev/null | wc -l); g_ok "$ns skills in .claude/skills (core: $(tr '\n' ' ' < "$SELF/core-skills.txt"))"
  fi
  echo; echo "== Home paths the skills use"
  for l in ~/.agents/playbooks ~/.claude/pstack-models.md ~/.claude/skills/autopilot; do
    if [ -e "$l" ]; then g_ok "$l"; else g_miss "$l (run $SELF/home-links.sh)"; fi; done
  echo; echo "== Can autopilot and catch-up run from the baseline alone"
  for t in python3 git node; do if command -v $t >/dev/null; then g_ok "$t present"; else g_skip "$t missing (autopilot/catch-up scripts need it)"; fi; done
  if command -v gh >/dev/null || [ -n "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ]; then g_ok "gh or a token env var present (ap-event writes the run record through the GitHub API)"; else g_skip "no gh and no token env var: ap-event spools locally only"; fi
  if [ -x "$P/.claude/skills/autopilot/ap-event" ]; then
    ( cd "$P" && timeout 30 "$P/.claude/skills/autopilot/ap-event" selftest 2>&1 | sed 's/^/         ap-event: /' | head -6 ); else g_skip "ap-event not in this project's autopilot skill"; fi
  [ -f "$SELF/bin/project-home.mjs" ] && g_ok "catch-up ledger helper present (.claude/baseline/bin/project-home.mjs; its remote is this project's own repo)" || g_skip "no catch-up ledger helper"
  echo; echo "== Private repo (full install)"
  if [ -n "$FULL" ]; then g_ok "claude-config checked out at $FULL: run $FULL/doctor.sh for the full check"
  else
    g_skip "no claude-config checkout: this machine runs on the baseline copies above"
    r="$(cd / && GIT_TERMINAL_PROMPT=0 timeout 15 git ls-remote https://github.com/da5ater/claude-config HEAD 2>&1 | head -1)"
    if echo "$r" | grep -qE '^[0-9a-f]{40}[[:space:]]+HEAD'; then g_ok "private repo reachable from here (a clone would work)"; else g_skip "private repo not reachable from here without a token (${r:-no answer})"; fi
  fi
  echo; if [ $BAD -eq 0 ]; then echo "doctor: baseline complete$([ -n "$FULL" ] && echo ', full install present')."; else echo "doctor: $BAD gap(s) in the baseline."; fi
  [ $BAD -eq 0 ]; exit $?
fi
. "$(dirname "$(readlink -f "$0")")/lib/common.sh"
GAPS=0; SECTION_GAPS=0
ok()    { printf '  ok     %s\n' "$*"; }
skip()  { printf '  skip   %s\n' "$*"; }
miss()  { printf '  MISS   %s\n' "$*"; GAPS=$((GAPS+1)); SECTION_GAPS=$((SECTION_GAPS+1)); }
stale() { printf '  STALE  %s\n' "$*"; GAPS=$((GAPS+1)); SECTION_GAPS=$((SECTION_GAPS+1)); }
section() { SECTION_GAPS=0; printf '\n== %s\n' "$*"; }
same() { [ -e "$1" ] && [ "$(readlink -f "$1" | norm)" = "$(readlink -f "$2")" ]; }
ignored() { grep -qxF "$1" "$R/doctor-ignore.txt" 2>/dev/null; }
CLOUD=false; [ "${CLAUDE_CODE_REMOTE:-}" = true ] && CLOUD=true
command -v jq >/dev/null || { echo "doctor: jq is required"; exit 2; }
printf "doctor (full) at %s in %s\ninstall: FULL (this checkout). Baseline copies are checked in each project with .claude/baseline/doctor.sh\n" "$R" "$([ "${CLAUDE_CODE_REMOTE:-}" = true ] && echo cloud || echo laptop)"
SK="$(repo_skills)"; NSK=$(wc -l <<<"$SK")

check_skill_dir() { # <dir> <label>: every repo skill linked there, nothing unmanaged beside them
  local dir="$1" n p bad=0
  for n in $SK; do
    p="$(repo_skill_path "$n")"
    if [ -L "$dir/$n" ] || [ -e "$dir/$n" ]; then
      if same "$dir/$n" "$p"; then :
      elif [ -L "$dir/$n" ]; then stale "$2/$n -> $(readlink "$dir/$n") (should reach $p)"; bad=1
      else stale "$2/$n is a real folder, not the repo's (bootstrap.sh moves it to ~/.claude-config-backup)"; bad=1; fi
    else miss "$2/$n (repo skill not linked)"; bad=1; fi
  done
  for e in "$dir"/*; do [ -e "$e" ] || [ -L "$e" ] || continue; n="$(basename "$e")"
    grep -qxF "$n" <<<"$SK" && continue; ignored "$n" && continue
    stale "$2/$n is not in the repo (copy it into agents-skills/ or list it in doctor-ignore.txt)"; bad=1; done
  [ $bad -eq 0 ] && ok "$NSK skills linked from the repo in $2"
  return 0
}

section "Claude Code"
for f in CLAUDE.md AGENTS.md pstack-models.md; do
  if same ~/.claude/$f "$R/$f"; then ok "~/.claude/$f -> repo"
  elif [ -e ~/.claude/$f ] || [ -L ~/.claude/$f ]; then stale "~/.claude/$f is not the repo's file"; else miss "~/.claude/$f"; fi
done
S=~/.claude/settings.json; want="$(render_settings)"
if [ -f "$S" ] && jq -e . "$S" >/dev/null 2>&1; then
  before=$SECTION_GAPS
  evs="SessionStart SessionEnd PreCompact PreToolUse"; $CLOUD && evs=PreToolUse   # cloud keeps only the guard hook: no sync, no Anki
  for ev in $evs; do
    [ "$(jq -c --arg e "$ev" '.hooks[$e]' "$S" | norm)" = "$(jq -c --arg e "$ev" '.hooks[$e]' <<<"$want")" ] || stale "settings.json hook $ev differs from the repo"; done
  for h in sync.sh bin/ankify-conversation bin/no-pgrep-wait bin/autopilot-gate; do [ -x "$R/$h" ] || miss "hook script $R/$h"; done
  [ $SECTION_GAPS -eq $before ] && ok "settings.json hooks match the repo (sync at session start and end)"
  before=$SECTION_GAPS
  if $CLOUD; then skip "cloud session: plugin settings come from the project"; else
  for id in $(jq -r '.enabledPlugins|to_entries[]|select(.value)|.key' <<<"$want"); do
    jq -e --arg i "$id" '.enabledPlugins[$i]==true' "$S" >/dev/null || miss "settings.json does not enable plugin $id"; done
  for id in $(jq -r '.enabledPlugins // {}|to_entries[]|select(.value==true)|.key' "$S"); do
    jq -e --arg i "$id" '.enabledPlugins[$i]' <<<"$want" >/dev/null || stale "settings.json enables $id, which the repo does not declare"; done
  for m in $(jq -r '.extraKnownMarketplaces // {}|keys[]' "$S"); do
    jq -e --arg m "$m" '.extraKnownMarketplaces[$m]' <<<"$want" >/dev/null || stale "settings.json marketplace $m is not in the repo"; done
  for m in $(jq -r '.extraKnownMarketplaces|keys[]' <<<"$want"); do
    [ "$(jq -c --arg m "$m" '.extraKnownMarketplaces[$m].source' "$S" | norm)" = "$(jq -c --arg m "$m" '.extraKnownMarketplaces[$m].source' <<<"$want")" ] || stale "settings.json marketplace $m differs from the repo"; done
  fi
  ! $CLOUD && [ $SECTION_GAPS -eq $before ] && ok "settings.json declares the $(jq '.enabledPlugins|length' <<<"$want") plugins and their marketplaces"
else miss "~/.claude/settings.json (absent or not valid JSON)"; fi
if [ "${CLAUDE_CONFIG_NO_PLUGINS:-}" = 1 ]; then skip "CLAUDE_CONFIG_NO_PLUGINS=1: plugin install state not checked"
elif $CLOUD; then skip "cloud session: plugins come from the project's .claude/settings.json, not from here"
elif command -v claude >/dev/null; then
  IP=~/.claude/plugins/installed_plugins.json; KM=~/.claude/plugins/known_marketplaces.json; pl=0; before=$SECTION_GAPS
  for id in $(jq -r '.enabledPlugins|to_entries[]|select(.value)|.key' <<<"$want"); do
    if [ -f "$IP" ] && jq -e --arg i "$id" '.plugins[$i]' "$IP" >/dev/null 2>&1; then
      p="$(jq -r --arg i "$id" '.plugins[$i][0].installPath' "$IP")"
      # A plugin from a local directory marketplace is read from that folder, so its cache path can be absent.
      mk="${id#*@}"; dp="$(jq -r --arg m "$mk" '.[$m].source | select(.source=="directory") | .path // empty' "$KM" 2>/dev/null)"
      [ -n "$dp" ] && [ -d "$dp/plugins/${id%@*}" ] && p="$dp/plugins/${id%@*}"
      if [ -d "$p" ]; then pl=$((pl+1)); else stale "plugin $id installed but its folder is gone: $p"; fi
    else miss "plugin $id not installed (run plugins.sh)"; fi; done
  for m in $(jq -r '.extraKnownMarketplaces|keys[]' <<<"$want"); do
    exp="$(jq -r --arg n "$m" '.extraKnownMarketplaces[$n].source|if .source=="github" then .repo else .path end' <<<"$want")"
    got=""; [ -f "$KM" ] && got="$(jq -r --arg n "$m" '.[$n].source // empty|if .source=="github" then .repo else .path end' "$KM" | norm)"
    if [ "$got" != "$exp" ]; then stale "marketplace $m registered as '${got:-nothing}', expected $exp (run plugins.sh)"
    else loc="$(jq -r --arg n "$m" '.[$n].installLocation' "$KM")"; [ -d "$loc" ] || stale "marketplace $m folder missing: $loc"; fi; done
  [ $SECTION_GAPS -eq $before ] && ok "$pl plugins installed, marketplaces registered, folders present"
else skip "claude CLI not installed: plugin install state not checked"; fi
check_skill_dir ~/.claude/skills "~/.claude/skills"
if same ~/.agents/playbooks "$R/agents-playbooks"; then ok "~/.agents/playbooks -> repo"
elif [ -e ~/.agents/playbooks ]; then stale "~/.agents/playbooks is not the repo's"; else miss "~/.agents/playbooks"; fi

section "Codex"
exp="$(mktemp)"; build_codex_agents > "$exp"
if [ ! -f ~/.codex/AGENTS.md ]; then miss "~/.codex/AGENTS.md"
elif cmp -s "$exp" ~/.codex/AGENTS.md; then ok "~/.codex/AGENTS.md is the shared instructions plus codex/AGENTS.codex.md"
else stale "~/.codex/AGENTS.md differs from AGENTS.md + codex/AGENTS.codex.md (link.sh regenerates it)"; fi; rm -f "$exp"
check_skill_dir ~/.agents/skills "~/.agents/skills"
before=$SECTION_GAPS
if [ -d ~/.codex/skills ]; then for e in ~/.codex/skills/*; do [ -e "$e" ] || [ -L "$e" ] || continue; n="$(basename "$e")"
  if grep -qxF "$n" <<<"$SK"; then stale "~/.codex/skills/$n shadows the repo skill of the same name (remove it; Codex reads ~/.agents/skills)"; fi; done; fi
[ $SECTION_GAPS -eq $before ] && ok "no stale copies in ~/.codex/skills"
if command -v codex >/dev/null; then ok "codex CLI $(codex --version 2>/dev/null | head -1)"; else skip "codex CLI not installed"; fi

section "T3 Code"
if [ -d ~/.t3 ] || command -v t3 >/dev/null; then
  echo "  (T3 Code runs Claude Code and Codex and reads their files: the two sections above are its instructions and skills)"
  T=~/.t3/userdata/settings.json
  if [ -f "$T" ] && jq -e . "$T" >/dev/null 2>&1; then
    over="$(jq -c . "$R/t3/settings.overlay.json")"
    if jq -e --argjson o "$over" '. as $s | $o | to_entries | all(.key as $k | $s[$k] == .value)' "$T" >/dev/null; then ok "$T carries the repo overlay (t3/settings.overlay.json)"
    else stale "$T differs from t3/settings.overlay.json (link.sh merges it)"; fi
    own="$(jq -r '.providerInstances // {} | to_entries[] | select(.value.enabled and (.value.driver=="claude" or .value.driver=="codex")) | select(((.value.config // {}) | to_entries | map(select((.key|test("home|dir";"i")) and (.value|tostring|length>0))) | length) > 0) | .key' "$T")"
    if [ -n "$own" ]; then for k in $own; do stale "T3 provider $k points at its own config folder, so it does not read the repo's files"; done
    else ok "T3 providers use the default Claude and Codex homes"; fi
  elif [ -d ~/.t3/userdata ]; then miss "$T absent or not valid JSON"; else skip "T3 Code has not run on this machine yet"; fi
  if command -v t3 >/dev/null; then ok "t3 CLI present"; else skip "t3 CLI not on PATH"; fi
else skip "T3 Code not installed here: nothing to set up (it picks up ~/.claude and ~/.codex)"; fi

section "Sync"
ST=~/.claude-config-status
if [ -d "$ST" ] && [ -n "$(ls -A "$ST" 2>/dev/null)" ]; then
  before=$SECTION_GAPS
  for f in "$ST"/*; do read -r s d t rest < "$f"; [ "$s" = fail ] && stale "$(basename "$f") failing since $d $t: $rest"; done
  [ $SECTION_GAPS -eq $before ] && ok "every sync step passed on its last run"
  if [ "$(find "$ST" -type f -mmin -2160 | wc -l)" -gt 0 ]; then ok "sync ran in the last 36 hours"; else stale "sync has not run for over 36 hours"; fi
elif $CLOUD; then skip "cloud session: sync does not run here"
else miss "no sync has run yet ($ST is empty): run $R/sync.sh"; fi
if git -C "$R" rev-parse '@{u}' >/dev/null 2>&1; then
  a=$(git -C "$R" rev-list --count '@{u}..'); if [ "$a" -eq 0 ]; then ok "no unpushed commits"; else stale "$a unpushed commit(s) in $R"; fi
else skip "repo branch has no upstream"; fi
if $CLOUD || [ "${CLAUDE_CONFIG_NO_TIMER:-}" = 1 ] || ! command -v systemctl >/dev/null || ! systemctl --user show-environment >/dev/null 2>&1; then skip "sync timer not applicable here"
else
  u=~/.config/systemd/user; before=$SECTION_GAPS
  for f in claude-config-sync.service claude-config-sync.timer; do render_unit "$f" | cmp -s - "$u/$f" 2>/dev/null || miss "$u/$f (run bootstrap.sh)"; done
  if [ $SECTION_GAPS -eq $before ]; then
    if systemctl --user is-enabled claude-config-sync.timer >/dev/null 2>&1; then ok "sync timer enabled (every 30 minutes)"; else miss "sync timer not enabled"; fi; fi
fi
for p in "$R"/skills/autopilot/projects/*.md; do [ -e "$p" ] || continue; d="$(sed -n 's/^dir:[[:space:]]*//p' "$p" | head -1)"
  if [ -d "$d" ]; then ok "cloud-sync project $(basename "$p" .md): checkout at $d"; else skip "cloud-sync project $(basename "$p" .md): no checkout at $d"; fi; done

printf '\n%s\n' "$([ $GAPS -eq 0 ] && echo 'doctor: all agents match the repo.' || echo "doctor: $GAPS gap(s).")"
[ $GAPS -eq 0 ]
