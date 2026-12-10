# Events (الأحداث)

The command center's event list (#85, slice 1). Each row is one thing that happened in a module, written by the app as it happens: a buyer or seller moved stage, a new person, listing or wish, a listing's asking price changed, a match made, a listing unconfirmed or withdrawn by the freshness job. Rows are never edited; the line (`name`) is Arabic, from the event's `line()` in its module (`packages/twenty-apps/alameen/src/command-center/modules/crm.module.ts`), with the record's name kept as one unit (U+2068 … U+2069). Steps live in `events.mjs`; the load numbers come from `events-load.mjs`.

## Sub-features

- `list` الأحداث in the menu, right under اليوم: كل الأحداث, newest first (حصل امتى descending), columns الحدث، النوع، حصل امتى، الشخص، العرض، العقار، عن إيه. الشخص, العرض and العقار link to the record.
- `triggers` people's edits come in through one database-event function per event (`crm-person-created`, `crm-lead-stage-changed` on buyerStage and sellerStage only, `crm-listing-created`, `crm-listing-price-changed` on askingPrice only, `crm-wish-created`). Each run starts one node process in the worker.
- `jobs` match-recent and match-nightly write crm.match.created for each Match they make, and listing-freshness writes crm.listing.unconfirmed and crm.listing.withdrawn, in the same run, 200 rows a request. No trigger listens to anything a job writes (`manifest.spec.ts` checks it against the module's `writes`).
- `once` an event's id comes from its type, its record and what tells two of them apart (the save time, the confirmation period), so a replayed trigger or a rerun job writes nothing new.

## How to get to it (user POV)

- Sign in, click الأحداث. Move a buyer's stage on the person's العميل tab, reload الأحداث: "مشتري اتنقل من … لـ …: <name>" is the top row, its الشخص cell opens the person.
- Create a listing: "عرض جديد: <name>". Change its asking price: "سعر العرض اتغير من … لـ …".
- A new match from match-recent (every five minutes): "مطابقة جديدة: <buyer> ← <offer>".

## Driving it with verify.mjs

- **Stage move.** `events-stage-change`: a probe buyer made through the API at اتواصل gets one crm.person.created; moved to مؤهل on its page, one crm.lead.stage_changed (STARTED to QUALIFIED, side buyer, the member as actor) within 30 s; الأحداث after a reload shows the row inside a `<bdi>`, linked to the buyer.
- **Listing.** `events-listing-created`: a listing made through the API gets crm.listing.created (listing, property and owner linked); a price edit one crm.listing.price_changed with both prices; an edit of `negotiable` none. Both rows show after a reload.
- **Match.** `events-match-created`: a wish for the probe buyer gets crm.wish.created; match-recent matches it with the probe listing and the Match has exactly one crm.match.created when the run returns.
- **Replay.** `events-replay`: the stage move's trigger payload run twice more writes nothing (`emitted: 0`), still one row; a second match-recent run adds no event about the buyer.
- **Cleanup.** `cleanup-events`: soft-deletes the probes, the events about them or their Matches, and the events whose line holds the run's stamp; the stage row is gone after a reload.

`--only sign-in,events-stage-change,events-listing-created,events-match-created,events-replay,cleanup-events`.

## Load (`events-load.mjs`)

`node .claude/skills/verify/events-load.mjs` prints (a) p50 and p95 of event createdAt minus the person's updatedAt over 30 single stage edits 2 s apart, (b) the worker's peak RSS over idle while 200 listings created in one request get their 200 events, the time to the last one and how many listings got more than one, (c) Redis used memory before and after. It destroys its probes at the end; `remove` alone cleans up an interrupted run.

`node .claude/skills/verify/events-load.mjs control` is the baseline for (b): the same 200-row create on Property, which has no event trigger, sampled the same way for 10 s. The difference between the two is what the trigger processes cost.

Measured 2026-12-10 on the 23 GB laptop (stack alameen-b17, app 0.15.1), three runs of the load and two of the control:

| Number | Result | Baseline |
|---|---|---|
| Stage edit to event row, 30 edits | p50 104–107 ms, p95 160–1127 ms (max 1815 ms, with other threads building) | #85 asks for a CRM change in Pulse within 5 s |
| 200 listings in one request, worker peak over idle | +871, +993, +577 MiB; the 200th event 4.6–5.5 s after the create; 200 events, none twice | control (200 properties, no trigger): +177, +9 MiB |
| Redis during the burst | +2.0 to +8.3 MiB | 128 MB cap |
| Idle stack total (`status.sh`) | 1466–1530 MiB | #41 target under 2 GB; triggers keep nothing resident |

So a bulk create costs about 600–1000 MiB for about 5 s: 20 short node processes at a time (Twenty's LOCAL driver, `DATABASE_EVENT_JOBS_CHUNK_SIZE`), however many rows. Human edits one at a time don't notice it, and the jobs never pay it because they write their own events in one batch.

Decision (Mohamed, 2026-12-10, #85): accept this burst rather than writing the created events from a 1-minute job.
