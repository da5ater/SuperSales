# Cloud sessions

Rules, skills and playbooks come from Mohamed's claude-config repo, cloned at session start into `~/claude-config` (see `.claude/cloud/setup.sh`). This repo keeps no copy of them.

- Read `~/.agents/playbooks/environments.md`: it is the one table of what differs in the cloud.
- If `~/claude-config` is missing or `autopilot` is not in the skill list, the clone failed: tell Mohamed that `CONFIG_TOKEN` is missing from the cloud environment, and stop.
- Run `~/claude-config/doctor.sh` to see what is missing or stale.
