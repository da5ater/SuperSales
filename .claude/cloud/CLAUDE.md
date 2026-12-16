# Cloud sessions

Rules, skills and playbooks come from Mohamed's claude-config repo, cloned with CONFIG_TOKEN, at session start into `~/claude-config` (see `.claude/cloud/setup.sh`). This repo keeps no copy of them, only its own autopilot settings file `.claude/skills/autopilot/projects/alameen.md`.

- Read `~/.agents/playbooks/environments.md`: it is the one table of what differs in the cloud.
- If `~/claude-config` is missing or `autopilot` is not in the skill list, the clone failed: tell Mohamed that CONFIG_TOKEN is missing from the cloud environment, and stop.
- Run `~/claude-config/doctor.sh` to see what is missing or stale.
