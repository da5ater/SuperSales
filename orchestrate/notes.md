# Objective (full send, started 2026-12-06)
Mohamed: "start autopilot full send, no handoff, I'm out; any question, do your best; you have my research vault for my preferences"; "go issue by issue".
Build the Al-Amin core module (map da5ater/alameen#1, build order step 1: Tauri + Twenty in Arabic, listings, leads, tenant id) as milestone "Core" issues labelled `build`, one piece at a time (7 GB RAM laptop), each: worktree, PR into develop, reviewer + verifier, merge by root under full-send grant, next piece.
Limits: 2 fix-forwards per PR, 6 agents per piece, stop after 2 blocked in a row or 8 merged, red develop CI stops the run.
Decisions to check: kept in decisions.md here.

# 2026-12-06T08:02:32-08:00: Mohamed is back, human in the loop
"ok iam here stop at handoff please human in the loop mode activated". Full-send grant ended: no merges. B2 builds to a click-through handoff, then waits for his OK. No new piece starts on its own.

# 2026-12-06T08:54:25-08:00: parallel allowed
Mohamed: "do parallel work as you like as long as there is enough RAM for my own usage, and stop at handoff". Rule: keep >= 2.5 GB available for him; one Twenty stack at a time; parallel = design panels, reviews, non-stack work.

# 2026-12-07T01:27:50-08:00: Mohamed OK on B2
"ok open the pr and merge and next gooooo": B2 PR opened and merged by root (grant for B2). Next piece builds to handoff and stops for his OK (human in the loop stands).

# 2026-12-07T02:31:32-08:00: WSL restart queued
Mohamed: restart WSL after B5 reviewer + verifier finish, before the B5 handoff. Before restarting: write state, stop the stack with down.sh, then `wsl.exe --shutdown` (kills this session; he reopens it). After reopen: up.sh, then the B5 handoff.

# 2026-12-07T03:12:09-08:00: NEXT AFTER WSL RESTART
1. cd ~/Personal/alameen-b5 && alameen/dev/up.sh
2. Spawn fresh sonnet fix agent with plans/B5-fix1.md (agent 6 of 7)
3. Fresh opus/sonnet verifier at new head (agent 7 of 7)
4. B5 handoff page (screenshots in handoffs/b5/), serve on :3350, stop for OK.
