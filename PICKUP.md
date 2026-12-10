# Al-Amin: pick up on another laptop (2026-12-10)

This branch, `autopilot-state`, holds what lived only on the first laptop: the autopilot state and decision log, plans, trails, handoff pages, and the project trap list. It isn't code. Never merge it.

## Restore on the new laptop
1. Clone the repo: `gh repo clone da5ater/alameen ~/Personal/alameen`, then `git checkout develop`.
2. Copy this branch's files into place:
   - `orchestrate/` goes to `~/.claude/orchestrate/alameen/`. It holds state.json, decisions.md, plans/, trail/ and handoffs/ screenshots.
   - `autopilot/alameen-project.md` goes to `~/.claude/skills/autopilot/projects/alameen.md`. It holds the settings and traps, and every builder brief carries it. Fix its `dir:` path if yours differs.
   - `handoffs/` goes to `~/Personal/SuperSales/handoffs/`. These are the click-through pages, served with `python3 -m http.server 3350 --bind 127.0.0.1` from that folder.
3. Start the dev stack: `alameen/dev/up.sh`. The first run builds for about 8 minutes, then creates the clean workspace عقارات الأمين.
   - Logins: mohamed@alameen.dev / mohamed@alameen.dev (also the server admin) and dad@alameen.dev / dad@alameen.dev.
   - Prefix commands with `export PATH=~/.local/bin:$PATH TMPDIR=~/.cache/alameen-tmp`.
   - Playwright browsers go in `~/.cache/alameen-playwright`, never in the shared cache.
4. GitHub: the repo belongs to the personal account da5ater. Write with `GH_TOKEN=$(gh auth token --user da5ater)`. Commits use Mohamed Dev <vincentvan205ater@gmail.com>, with no AI attribution.

## Where things stand
| Piece | Issue | State |
|---|---|---|
| B1, B2, B5, B10, B3 | #31 #32 #35 #48 #33 | merged into develop |
| CI speedup | — | merged (#87). PRs reuse develop's cache, and app-only PRs skip the root install |
| B6a: stages, wishes, auto-match | #36 | merged (#86) |
| **B9: media, posts, Vivia card** | #45 | **3 stacked PRs open: #92 → #93 → #94**. The full verify passes 44/44 on develop 04972dc1da. Still owed: an independent review of the fixes made after the agent budget ran out. Then merge #92, #93, #94 in that order. Resume note: #45 issuecomment-7581293046. Follow-ups: #95, #96. |
| B6b: Calls, broker detection (distinct flats per phone) | #36 | next; plan in orchestrate/plans/B6.md, B6-opus.md |
| B6c: #57 #64 #65 #66 #68 | #36 | after B6b |
| B4: Tauri desktop shell | #34 | queued. It opens اليوم at /page/<todayPageId> (`node alameen/dev/seed.mjs --ids`) |
| B8: viewings, deals, commission | #39 | blocked by #36 (B6) |
| B7 sample data | #37 | blocked by #36 |
| B11 reports, B12 variables | #50 #51 | need B6 calls and B8 deals |
| B13 import | #52 | waits on the privacy roadmap #49 |
| B14 outreach queue | #53 | after B6 (it touches Person and اليوم) |
| #74 the rest of اليوم | #74 | waits on B6/B8 objects |

## Rules learned
They're in `autopilot/alameen-project.md` (traps) and `orchestrate/decisions.md`. The ones that cost the most time:
- **One dev stack at a time on a 7 GB machine.** Start the stack under `flock -o ~/.cache/alameen-tmp/heavy.lock`, and run builds and verify under plain `flock`.
- **Cap front builds.** Use `NODE_OPTIONS=--max-old-space-size=3072`. A vite build hit 4.75 GB.
- **Twenty writes at most 200 rows per call.** Chunk every bulk write.
- **App crons need the cron trigger.** up.sh schedules it.
- **No Twenty core changes in app pieces.** Our code lives in `packages/twenty-apps/alameen`.
