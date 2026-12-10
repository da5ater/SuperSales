# Decisions to check (made without Mohamed during full send)
- 2026-12-06 SuperSales = the Al-Amin sales system (Mohamed's pick); project file alameen.md.
- 2026-12-06 One slot, not three: 7 GB RAM, ~2 GB free (measured with `free -g`). Mohamed also said "go issue by issue".
- 2026-12-06 Base branch `develop` (created from main), release `main`, like WatchItOut.
- 2026-12-06 Tenant = Twenty's workspace (it already carries workspaceId on every record), so no separate tenant-id piece.
- 2026-12-06 B1 merges with a merge commit, not squash, so Twenty's history stays (map ruling #9 says history imported).
- 2026-12-06 B1 bumps node-ical ^0.20.1 → ^0.21.0 (0.20.1 is gone from npm; Twenty main already uses ^0.21.0).
- 2026-12-06 CI runs on push to every branch (GitHub sent no pull_request event for the 12k-commit import PR; an Actions probe proved Actions works).
- 2026-12-06 B2: `npx playwright install chromium` removed an unused chromium-1243 from the shared ~/.cache/ms-playwright (Playwright cleans browsers no project pins). If another project needs it, `npx playwright install` there brings it back.
- 2026-12-07 .wslconfig autoMemoryReclaim dropcache → gradual (backup .wslconfig.bak-2026-12-07); takes effect after `wsl --shutdown`. Mohamed asked to be smart with memory and to take any trick that helps.
- 2026-12-07 (Mohamed's pick) stopped, not removed, the dsr-* and dopay-wb-panel-clone-* containers and dopay-redis (~480 MB); data volumes kept. Bring back with `docker start <name>` or `docker compose up -d` in each project.
- 2026-12-07 (Mohamed's pick) deleted old Claude temp folders (Nov 25 – Dec 1) under /tmp/claude-1000/-home-mohamed-Work-dopay-wb-panel-clone; kept the live session's folder.
- 2026-12-07 WSL restart (for gradual reclaim) is not something this session can run: `wsl --shutdown` also kills this Claude session's own process. Mohamed runs it from Windows PowerShell between pieces.
- 2026-12-07 (Mohamed) Privacy of people seen in groups (poster as Person, phones seen): roadmap, not now.
- 2026-12-07 (Mohamed) Brokers blocked unless their Office is a partner (honours splits).
- 2026-12-07 (Mohamed) Fee is in scope. Commission default 1% from each side, with an option to take it from one side only.
- 2026-12-07 (Mohamed) Two stage lists. Buyer: started → qualified → call booked → call → fee agreed → viewing → deal; seller: started → qualified → call → shoot booked → listed; both can end lost.
- 2026-12-07 (Mohamed) Dashboards shown; add a money dashboard and a funnel dashboard.
- 2026-12-07 (Mohamed) B5-side vault gaps go into the current B5 PR; the rest become sub-issues under their pieces. B5 addition gets its own budget of 3 agents (builder, reviewer, verifier); B5's first 7 are spent.
- 2026-12-08 (Mohamed) B10: Today opens from the B4 desktop shell (no Twenty core change); menu adds المناطق and الظهورات after المهام; Office status is one select (عادي/شريك/محظور); new workspaces get the person→company workflow off and Twenty's sample records soft-deleted.

## 2026-12-08 B10 clean workspace
Mohamed after the B10 click-through: remove all boilerplate data, only clean data for his work. Dev stack stops using Twenty dev seed (Apple etc.); one clean workspace via production sign-up + our own Arabic sample data; verify moves to it. Same B10 PR. Budget extended past 6.

## 2026-12-09 B6
Mohamed: auto-match up to 10% over budget and no-price posts match (marked); a Wish has several areas; matches only on اليوم and the buyer page (no task, no push); broker likelihood counts distinct flats posted. B6 split into B6a (stages, Wish, Match, boards, اليوم), B6b (Call, broker), B6c (#57 #64 #65 #66 #68).

## 2026-12-09 B3 early
Mohamed picked B3 (Arabic RTL) to build now in a separate thread, alongside B6 (overrides the #47 order for B3). Worktree alameen-b3, its stack only when memory allows.

## 2026-12-09 Parallel threads
Mohamed: open every piece that can run in parallel, each in its own thread. Opened B3 (#33), B9 (#45), B4 (#34). Held back: B14 (#53, overlaps B6 Person and اليوم; after B6a merges), B11 (#50, needs B6 funnel + B8 deals), B12 (#51, needs Calls B6b + Deals B8), B13 (#52, real data import waits on privacy #49), B7 (#37) and B8 (#39) blocked by #36. Shared rule: heavy steps under flock ~/.cache/alameen-tmp/heavy.lock; start a stack only with >=4.5 GB free; never stop another thread's stack.
- 2026-12-09: Mohamed started only B9; B4 chip withdrawn, B4 stays queued.

## 2026-12-09 B3 (Mohamed)
Arabic font: bundle Noto Sans Arabic locally. Digits: Latin 0123 everywhere (also where Intl ar-SA would give ٠١٢٣). Sign-in page always Arabic, even on an English browser, until that person picks English. Add a dev-only English test login verify@alameen.dev (حساب الاختبار) for the verify skill. My calls: PostCSS logical-props plugin over source edits; external-link and undo icons not mirrored.

## 2026-12-09 B9
Mohamed: three stacked PRs (B9a objects + privacy, B9b readiness, B9c media checksum/thumbnail), one builder. Vivia may say everything we know, incl. negotiable, installments, street and map pin; private only bottom price, commission (net to seller, fee paper), price-drop plan, owner identity, other offices, our estimates. Duplicate upload: second copy destroyed, a task says which photo was kept. Papers rule for readiness: licence status set.
- (autopilot call) Property notes private (free text may hold owner details); photos count for Vivia only when attached to the Listing; BEDROOM shot added, not required.
- 2026-12-09 (Mohamed) B3: open the PR and merge it, no handoff page. Merge still waits on CI, reviewer and verifier clean at one head.

## 2026-12-09 CI speedup
PR 87 merged (b71fda4136): CI on pull_request into develop + push develop; only develop saves the node_modules cache; app-only changes skip the root install. Measured: branch checks 573 s install -> 157 s restored.
