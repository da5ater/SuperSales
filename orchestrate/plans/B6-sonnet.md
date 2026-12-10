# B6 plan, sonnet runner (2026-12-09)

Goal: Mohamed can track every lead in the `alameen` Twenty app: who they are (buyer, seller, broker), what a buyer wants (Wish, طلب), where each lead stands (stage), and every call. Built to a click-through handoff on عقارات الأمين.
Smallest change that meets it: Person fields and stages, two new objects (Wish, Call), views and Today sections, then the two jobs #36 names (broker detection, auto-match). No core edits, no tenant_id (#43).

Paths: app = `packages/twenty-apps/alameen`; Twenty source = `packages/twenty-server/src/engine/...` unless a path starts `twenty-shared`, `twenty-sdk` or `twenty-apps`. Principles that shaped this plan: model-the-domain (one owner per fact), make-operations-idempotent (deterministic ids), sequence-verifiable-units (spike first), subtract-before-you-add (no Match object, no stored blocked flag), laziness-protocol (reuse api.ts and the freshness task pattern).

## Headline calls

1. **The whole of #36 does not fit ~1,500 lines.** Estimate ~2,500. Cut into three PRs: **B6a** data and views (units 2-5, ~1,450), **B6b** broker detection and auto-match (units 6-9, ~1,000), **B6c** the old B6b list (#57, #64, #65, #66, #68). Reason for moving matching out of B6a: it is the only part with a runtime risk (below), and B6a is useful without it.
2. **Riskiest mechanism: the database-event trigger runs one child process per record.** The trigger exists in v2.9 and works the way #43 says (proof below), but the local driver spawns a node process for every execution (`logic-function-drivers/drivers/local.driver.ts:200`, `.../local/services/local-child-process-runner.service.ts:146`). Twenty runs up to 20 at once (`core-modules/logic-function/logic-function-trigger/triggers/database-event/call-database-event-trigger-jobs.job.ts:19,66-77`, executed with `Promise.all` at `.../jobs/logic-function-trigger.job.ts:26-38`), and refuses past 1,000 executions per minute per workspace (`logic-function-executor.service.ts:226-233`, `twenty-config/config-variables.ts:585,594`). A B5 ingest of 200 sightings is 200 spawns on a 7 GB laptop. So: the event is the fast path, a cron sweep is the guarantee, and unit 1 measures whether the fast path is affordable (fallback in unit 1).
3. **Two stage fields on Person, none on Wish.** Wish gets a small `status` only.
4. **Wish owns what a buyer wants; Person owns who the buyer is.** The #36 buyer fields "budget band, cash or installments, move-in" appear in both the Person list and the Wish list; a buyer can have two wishes with different budgets, so they live on Wish only.

## Data shape

Record = typed by a person. Derived = written only by a job, rebuilt idempotently (#42).

### Person (Twenty's standard object; the app adds fields; `Person.company` is the Office, already labelled المكتب, `make-it-ours/state.ts:84`)

| Field | Type | Kind | Notes |
|---|---|---|---|
| `roles` | MULTI_SELECT: SELLER مالك, BUYER مشتري, BROKER سمسار, ASKS_A_LOT بيسأل كتير | record | A Person who is buyer and seller carries both. MULTI_SELECT is supported (`twenty-sdk/src/sdk/define/fields/validate-fields.ts:31`). |
| `buyerStage` | SELECT: STARTED, QUALIFIED, CALL_BOOKED, CALL, FEE_AGREED, VIEWING, DEAL, LOST; nullable, no default | record | Empty = not a buyer lead. |
| `sellerStage` | SELECT: STARTED, QUALIFIED, CALL, SHOOT_BOOKED, LISTED, LOST; nullable | record | Two fields, not one: the lists differ, a person can sit in both funnels at once, and a kanban groups by exactly one select (`twenty-shared/src/application/viewManifestType.ts:72`). |
| `lostReason` | SELECT: NO_MIDDLEMAN, SELLING_MYSELF, REFUSED_FEE, FAMILY_DECISION, NO_MAGIC_STATEMENT, NO_ANSWER, OTHER (#58) | record | One reason serves either funnel. B6c's silent timer sets NO_ANSWER; options may be added later, never removed. |
| `leadSource` | SELECT: AD, POST, GROUP, PAGE_DM, DIRECT_OUTREACH, REFERRAL, SIGN, DAD | record | Named `leadSource`, not `source`, so nobody confuses it with `Sighting.source` (a different list). |
| `temperature` | SELECT: HOT, WARM, RESEARCHING (#62) | record | Also covers #38's "seriousness"; "source warmth" is `leadSource`, so neither gets its own field. "Move-in under 3 months = hot" is a rule Mohamed applies when answering the 6-question filter; not auto-derived (a date-derived value goes stale daily). |
| `buyerLocation` | SELECT: LOCAL, ABROAD | record | Abroad means video viewing and power of attorney (#38). |
| `moneyStatus` | SELECT: READY, MUST_SELL_FIRST (#60) | record | "Links the buyer to a seller lead" needs no relation: the same Person carries `sellerStage`. If the seller is a different person, the note field says so. |
| `visitMode` | SELECT: VISIT_NOW, VIDEOS_ONLY (#60) | record | |
| `priceWanted` | CURRENCY EGP | record | Seller. |
| `moneyNeededBy` | DATE | record | Seller. |
| `followUpAt` | DATE_TIME | record | #56 next contact. Today lists it when due. A person clears or moves it; nothing auto-clears it (see Q2 and invariant 9). |
| `firstReplyAt` | DATE_TIME | record | #61. Arrival time is `Person.createdAt` (a lead is created when the first message lands); report side is #50. |
| `consentAt` DATE_TIME, `consentHow` TEXT, `inLeadsGroup` BOOLEAN, `inBroadcastList` BOOLEAN | | record | #63. |
| `funnelVersion` | TEXT | record | #59 (also on Call). |
| `referredBy` M2O Person, `referrals` O2M Person | relation | record | #67. Reward owed/paid sits on the Deal (B8). Self relation: proven in unit 1. |
| `wishes` O2M Wish, `calls` O2M Call | relation | record | Counterparts of the M2O fields below. |
| `postsSeen` NUMBER, `groupsSeen` NUMBER, `brokerLikelihood` SELECT (LOW, MEDIUM, HIGH; null = never posted) | | **derived** (B6b) | Written only by the broker job. "Phones seen" gets no field: Twenty's Person has one primary phone plus additional phones (`phonesPrimaryPhoneNumber`, `phonesAdditionalPhones` in the dev DB), one phone belongs to one Person after B6c's #64, and until then the poster Person is the phone. |

Blocked is **not stored**. One owner: the Office. Rule, a pure function `isReplyBlocked(person.roles, office.relationship)` in `src/jobs/broker.ts`, tested: blocked when the Office is BLOCKED, or when the Person has role BROKER and the Office is not PARTNER (a broker with no Office is blocked; a partner Office is exempt, matching #47/#48 and the B10 `relationship` select, `fields/office-relationship.field.ts`). Vivia reads `people { roles company { relationship } }` and applies it. A stored copy would go stale the moment an Office flips to BLOCKED.

### Wish (new object, `wishes`, الطلبات, menu slot -70 reserved in `navigation-menu-items/today.navigation-menu-item.ts:5-8`)

| Field | Type | Notes |
|---|---|---|
| `name` | TEXT | label, nullable ("شقة في الاستاد"). |
| `buyer` | M2O Person (`buyerId`), onDelete SET_NULL, mirrors `Sighting.poster` (`objects/sighting.object.ts:84-98`) | |
| `status` | SELECT OPEN (default), PAUSED, FOUND, CLOSED | Only OPEN wishes match. Human-set. |
| `dealType` | SELECT SALE (default), RENT | Same shape as Listing's (`objects/listing.object.ts:78-93`). |
| `types` | MULTI_SELECT, the Property.propertyType keys (`objects/property.object.ts:98-106`) | Empty = any type. |
| `area` | M2O Area, nullable | Empty = anywhere. One area per wish (Q1). |
| `budgetMin`, `budgetMax` | CURRENCY EGP, nullable | The band, total price for SALE, per month for RENT (same meaning as `askingPrice`, `objects/listing.object.ts:113-120`). |
| `payment` | SELECT CASH, INSTALLMENTS, EITHER (default) | |
| `downPaymentBudget` | CURRENCY, nullable | #60 down payment they can afford. |
| `installmentYearsMin` | NUMBER INT, nullable | #60 years they want at least. |
| `moveInBy` | DATE, nullable | |

### Call (new object, `calls`, المكالمات; no menu item, reached from the Person page, B10's menu list has none)

| Field | Type | Notes |
|---|---|---|
| `name` | TEXT | label, nullable. |
| `person` | M2O Person (`personId`), SET_NULL | |
| `callAt` | DATE_TIME | When it is, or was. |
| `outcome` | SELECT WON, LOST, FOLLOW_UP; **nullable** | Empty means the call is booked, not yet done. This is #56's "booked call": a Call with no outcome, so logging the outcome removes it from Today by itself (Q2). |
| `branch` | SELECT SELLER, BUYER | #59. |
| `channel` | SELECT CALL, WHATSAPP_CALL, DM, FACE_TO_FACE | #38. |
| `emotion` | TEXT | #38 gives no value list; free text until the vault names one. |
| `lengthMinutes` | NUMBER INT | #59. |
| `recordingConsent` | BOOLEAN default false | #59. |
| `recordingUrl` | LINKS | #38. |
| `commitment` | NUMBER INT, 1-10 | #59. |
| `magicStatementHeard` | BOOLEAN default false | #59. |
| `objections` | MULTI_SELECT: NO_MIDDLEMAN, SELLING_MYSELF, REFUSED_FEE, FAMILY_DECISION, NO_MAGIC_STATEMENT | #58; "counted" = filter by each value (reports are #50). |
| `scriptVersion`, `offerVersion`, `funnelVersion` | TEXT | #38 experiments. |
| `notes` | TEXT | |

Both objects get Twenty's timeline, Notes, Tasks and Files tabs for free, and Task/Note targets: Twenty adds a `target<Object>Id` relation to TaskTarget, NoteTarget and Attachment for every custom object (`metadata-modules/object-metadata/utils/build-default-relation-flat-field-metadatas-for-custom-object.util.ts:28-30,77-79`; the dev DB shows `taskTarget.targetListingId`, `targetSightingId`).

### Task.taskKind: add WISH_MATCH (طلب لقى عرض)

Option added to the existing select (`fields/task-kind.field.ts`); adding an option is allowed, removing is not (README rule).

### Indexes (#41: every relation and filter field)

`wish.buyer`, `wish.area`, `wish.status`, `call.person`, `call.callAt`, `person.buyerStage`, `person.sellerStage`, `person.followUpAt`, `person.brokerLikelihood` (B6b). `Person.companyId` is already indexed (dev DB `IDX_ae09ff97...`); `sighting.poster` exists (`indexes/sighting-poster.index.ts`). Via `indexOn` (`indexes/index-on.ts`). Cross-field uniqueness cannot be a Twenty constraint; the only uniqueness we need is the task id (primary key), below.

### Broker detection (B6b), what "seen" is stored on

Nothing new on Sighting: the poster phone is the Person on `Sighting.poster` (`objects/sighting.object.ts:84`; B5 sightings already carry it, indexed). Per poster, over sightings with `source = FACEBOOK_GROUP` (Q3):
- `postsSeen` = distinct `postUrl` (a repriced re-post of the same URL is a new Sighting but the same post; a hand-entered group sighting with no URL counts once per row).
- `groupsSeen` = distinct group id parsed from the URL path `/groups/<id>/` by a pure function; a URL that is not a group URL adds no group.
- `brokerLikelihood`: 1 post LOW, 2 MEDIUM, 3 or more HIGH (#36, #38). Rent sightings count: a broker who posts rentals is still a broker. The job never sets `roles`; Mohamed confirms a broker by adding BROKER.

### Auto-match (B6b)

- **Mechanism.** `defineLogicFunction` with `databaseEventTriggerSettings: { eventName: 'listing.created' }` (type `twenty-shared/src/application/logicFunctionManifestType.ts:25-28`; validation `twenty-sdk/src/sdk/define/logic-functions/define-logic-function.ts:37-41`; stored by `core-modules/application/application-manifest/converters/from-logic-function-manifest-to-universal-flat-logic-function.util.ts:34-36`). Event names are `<nameSingular>.<operation>` (`call-database-event-trigger-jobs.job.ts:80-97`), so `listing.created` and `sighting.created`. Fired for every create through the API, including ours: `entity-events-to-db.listener.ts:40-41,102-108` enqueues each batch with `retryLimit: 3`, which BullMQ turns into 4 attempts (`message-queue/drivers/bullmq.driver.ts:248`). So **at least once**: the handler must be idempotent. One execution per created record: `transform-event-batch-to-event-payloads.ts:34` builds one payload per event. Payload = `{ ...batch info, recordId, userId?, properties: { after, ... } }` (`twenty-shared/src/database-events/object-record.base.event.ts:3-13`, `object-record-create.event.ts`); examples in repo: `twenty-apps/fixtures/rich-app/src/logic-functions/on-post-card-created.function.ts:13-15`, `twenty-apps/internal/twenty-partners/src/logic-functions/on-opportunity-auto-match.ts:9-20`. The handler uses only `recordId` and re-reads the record, so it never trusts payload columns.
- **Three functions.** `on-listing-created` (match), `on-sighting-created` (match, then recount that poster's broker numbers), `wish-sweep-nightly` (cron `30 5 * * *`: match every Listing and Sighting created in the last 48 hours, rebuild all broker numbers). A function may carry a cron and an event trigger (no exclusion in `define-logic-function.ts`), but an event trigger takes one `eventName`; `*.created` would run on every Task and timeline row, so no wildcards. Cron handlers receive `payload: {}` (`logic-function-trigger/triggers/cron/cron-trigger.cron.job.ts:86`), which is how the handler tells them apart.
- **Pure rule** `wishFits(wish, buyer, candidate)` in `src/jobs/wish-match.ts`, all of these:
  1. wish `status = OPEN`; buyer not deleted and `buyerStage` not LOST; buyer is not the listing owner / sighting poster.
  2. candidate is a Listing with `status = AVAILABLE`, or a Sighting; both must have a Property (no Property, no type or area to test: skipped, counted in the summary).
  3. `dealType` equal.
  4. `types` empty or contains `property.propertyType`.
  5. `area` empty or equals `property.areaId`.
  6. total price: Listing `askingPrice`; Sighting `price` normalized to total by `normalizeTotal(price, unit, sizeM2)` (TOTAL as is, PER_M2 times size, PER_QIRAT divided by 175 times size, null when size is missing; reuses `QIRAT_M2` from `jobs/market.ts:7-25`). A wish with any budget bound and a null price does not match.
  7. `budgetMin <= price <= budgetMax`, a missing bound is open.
  8. payment, for SALE wishes: CASH and EITHER pass. INSTALLMENTS on a Listing needs `downPaymentPercent` set, `price x percent / 100 <= downPaymentBudget` when that is set, and `installmentYears >= installmentYearsMin` when both are set. INSTALLMENTS on a Sighting (no installment data) passes and the task title says "التقسيط مجهول" (Q4).
- **Notification = a Task on اليوم.** Twenty has no user notification service: `packages/twenty-server/src/engine/core-modules` has no notification module (directory listing), so "notifies" is a Task with `taskKind = WISH_MATCH`, `assigneeId` from the existing `callAssignee` (`jobs/freshness.ts:66`, `CALL_ASSIGNEE_EMAIL`), `dueAt = now`, title `طلب مناسب: <buyer> ← <listing or sighting name>`, and three TaskTargets (Person, Wish, Listing or Sighting; `targetWishId` exists once Wish exists). Shown by a new اليوم section (a view and one `SECTIONS` entry, as `today/sections.ts:7-9` describes).
- **Idempotency by primary key.** Task id = `uid('match.<wishId>.<listing|sighting>.<recordId>')`, target ids = `uid('<taskId>.person|wish|record')`; "find before create" through `api.readByIdsWithDeleted` then `api.createMany` (`jobs/api.ts:73,82`), the same pattern as `listing-freshness.logic-function.ts:70-92`. A retry, a second event, and the nightly sweep all hit the same ids and create nothing. A task Mohamed deleted stays deleted (the lookup includes soft-deleted rows). A price drop is a new Sighting (append-only), so it can notify; an edit to an existing Listing does not fire (create only, per #43).
- **Cost.** Per event: one read of the record and its Property, one read of OPEN wishes filtered in GraphQL by `status`, `dealType` and `areaId in (null, X)` (all indexed), the rest in JS, one batched create. Wishes are tens to hundreds.

### Leads views, how a kanban works in the SDK

`defineView({ type: ViewType.KANBAN, objectUniversalIdentifier: <Person>, mainGroupByFieldMetadataUniversalIdentifier: <select field id>, groups: [{ universalIdentifier, fieldValue: '<OPTION_VALUE>', position, isVisible }], fields: [...] })`; fields in `twenty-shared/src/application/viewManifestType.ts:62-83`, enum `types/ViewType.ts:3`, worked example `twenty-apps/fixtures/rich-app/src/views/post-cards-by-status.view.ts:13-62` (the server maps it at `metadata-modules/flat-view/utils/from-view-entity-to-flat-view.util.ts:75-106`). One group per option value; the card fields come from `fields` (use the app's `columns()` helper, `views/columns.ts`). Filters `IS_NOT_EMPTY` etc. exist (`twenty-shared/src/types/ViewFilterOperand.ts:1-17`). Our app has TABLE and TABLE_WIDGET views only, so a kanban on Person is unproven here: unit 1 proves it.
Views: `المشترين حسب المرحلة` (kanban `buyerStage`, filter `buyerStage` not empty), `البايعين حسب المرحلة` (kanban `sellerStage`, filter not empty), `السماسرة` (table, B6b), `كل الطلبات` (Wish INDEX), `كل المكالمات` (Call INDEX). The two kanbans sit in the People view picker; the menu item stays "الناس" (B10's menu is settled).

### Today additions (B6a, #74 part)

Two sections: `متابعات مستحقة` (Person TABLE_WIDGET, `followUpAt` is in past OR is today, the same OR group as `views/today-calls-due.view.ts:35-44`) and `مكالمات محجوزة` (Call TABLE_WIDGET, `outcome` is empty AND `callAt` in past OR today). B6b adds `مطابقات جديدة` (Task, kind WISH_MATCH, open).

## Units

Each ends in a check. Run all gates in `packages/twenty-apps/alameen`: `yarn lint && yarn typecheck && yarn test`; bump `package.json` version and run `alameen/dev/app.sh` before any live check. Environment per the trap list (`TMPDIR=~/.cache/alameen-tmp`, one stack, `down.sh` at the end).

**U1. Spike (blocking, throwaway, ~120 lines, none of it merged except what U3 and U8 rebuild).** On a scratch branch with the real Wish object skeleton:
- (a) `on-listing-created` (`listing.created`) writes one Task with id `uid('spike.'+recordId)`. Check: create a Listing through GraphQL with a workspace key (`alameen/dev/workspace-key.sh`); the Task appears within seconds; the handler logs `payload.name`, `recordId`, and whether `properties.after` carries `propertyId`.
- (b) at-least-once: the handler throws on its first run for a Listing named `RETRY…`. Check: it runs again (worker log), exactly one Task exists afterwards.
- (c) burst: create 200 Listings in one `createListings` call. Check, and record: executions that ran, wall time, peak RSS of worker plus children (`alameen/dev/status.sh` sampling), any `RATE_LIMIT_EXCEEDED`. **Decision rule:** if the burst adds more than 600 MB RSS, takes more than 90 s, or loses any event, drop the event triggers and run the same handler as a `*/5 * * * *` cron sweep (near-real-time, one process per run); say so in the PR. Otherwise keep event plus nightly sweep.
- (d) Person self relation `referredBy`/`referrals` and a KANBAN view on Person grouped by `buyerStage` install on the dev workspace and render (Playwright screenshot of the board with 2 test people in different columns, and a person dragged to another column keeps the value after reload). If the self relation fails, `referredBy` moves to B6c and the rest is unaffected.
- (e) `taskTarget` gains `targetWishId` after install (psql: `select column_name from information_schema.columns where table_name='taskTarget'`).
Output: a findings note in the PR body with the numbers. Stop and report if (a) or (b) fail.

**U2. Person fields, stages, taskKind option (B6a, ~450 lines).** `ids.ts` entries (a key is never renamed; `manifest.spec.ts` snapshots every id), one `fields/person-*.field.ts` per Person field above (B6a ones only), `WISH_MATCH` option, Person indexes, labels in Arabic RTL-safe (names inside `<bdi>` where the front shows them; trap list). Check: `yarn test` (snapshot updated and reviewed: only additions), `app.sh`, then psql shows the new columns on `person` and `app.sh --check` is clean (it also dry-runs make-it-ours).

**U3. Wish and Call objects, relations, indexes (B6a, ~400 lines).** `objects/wish.object.ts`, `objects/call.object.ts` with `arabicDefaultFields`, `Person.wishes`/`Person.calls`, `Area.wishes` (field on `objects/area.object.ts`), indexes. Check: manifest spec passes (Arabic labels, label identifier field exists per `__tests__/manifest.spec.ts`); GraphQL creates a Person, a Wish (buyer, area, types, budget), a Call (person, outcome null); reads them back through the relations; soft-deleting a Person leaves the Wish row with `buyerId` null? (SET_NULL fires on destroy only, so assert the actual behavior and record it).

**U4. Views, menu, Today, Person page (B6a, ~330 lines).** Two kanbans, `كل الطلبات`, `كل المكالمات`, Wish menu item (-70), two Today sections (`today/sections.ts` plus two view files), a Person tab `الطلبات والمكالمات` with relation cards (copy `page-layouts/person-market-tab.page-layout-tab.ts`, position ~160), update `fieldsView` for Wish and Call record pages. Check: manifest spec (every new view has columns; Today widgets point at views), then `app.sh --check`.

**U5. Seed and verify steps for B6a (~300 lines).** Extend `alameen/dev/seed.mjs` by fixed ids: 2 buyers and 1 seller at different stages, 1 wish, 1 booked call (phones `+2010999900xx`, names end in (عينة)). New `leads.mjs` steps in `.claude/skills/verify/` plus `features/leads.md`. Check: full `verify.mjs` passes, then `down.sh`. **Gate: B6a PR opens here.**

**U6. Pure rules and tests (B6b, ~330 lines).** `src/jobs/wish-match.ts` (`wishFits`, `normalizeTotal`, task id helper), `src/jobs/broker.ts` (`postsOf`, `groupOf(url)`, `likelihood`, `isReplyBlocked`), vitest in `src/jobs/__tests__/`. Check: `yarn test`, table tests below.

**U7. Broker detection (B6b, ~230 lines).** Fields `postsSeen`, `groupsSeen`, `brokerLikelihood`, index, `السماسرة` table view, the `on-sighting-created` recount path and the nightly rebuild (`createApi().readAll` over group sightings with poster, `updateByValue` guarded by the value read, so a second run writes 0). Check: live, three FACEBOOK_GROUP sightings with distinct URLs from one test poster raise `brokerLikelihood` to HIGH within seconds; the manual trigger of the nightly (see verify skill: `executeOneLogicFunction`) writes 0 rows the second time.

**U8. Auto-match (B6b, ~300 lines).** `on-listing-created`, `on-sighting-created` match path, `wish-sweep-nightly`, the `مطابقات جديدة` section and view. Role: no new permission needed (it already reads and updates all records and creates Tasks, `roles/default.role.ts:19-22`); confirm in the check. Check: live, create a Wish then a matching Listing: one Task with three targets appears; update the Listing: still one; run the sweep: still one; delete the Task, run the sweep: stays deleted.

**U9. Verify steps and numbers for B6b (~220 lines).** `leads.mjs` steps (below), before/after numbers for #41 (U1's burst numbers plus sweep time at 250 wishes x 250 candidates, reusing `jobs-at-scale.mjs` style). Check: full `verify.mjs`.

## Invariants (reviewer tests these)

1. Jobs write only derived fields (`postsSeen`, `groupsSeen`, `brokerLikelihood`) and create Tasks and TaskTargets. They never write `roles`, either stage, `lostReason`, `followUpAt`, any Wish or Call field.
2. Every handler is idempotent and safe on 4 attempts and on event plus sweep together: ids are deterministic, a second run writes 0 rows and creates 0 tasks.
3. Handlers read current state by `recordId`; they never trust `properties.after`.
4. Rent sightings and listings match only RENT wishes and never feed any SALE number (`jobs/market.ts`); broker counts include rent.
5. No match for: non-OPEN wish, LOST buyer, buyer who is the owner/poster, a candidate with no Property, a non-AVAILABLE Listing.
6. A task a person deleted is never recreated.
7. Blocked is computed, never stored; BLOCKED follows the Office, PARTNER is exempt.
8. All writes chunked to 200 (`jobs/api.ts:7`); queries stay inside the workspace token's workspace (`jobs/api.ts` comment, executor env `logic-function-executor.service.ts:313-336`).
9. Known limit, documented: nothing auto-clears `followUpAt`; a lead marked LOST with a stale `followUpAt` stays on اليوم until it is cleared.
10. No core edits, no tenant_id, no key renamed or field removed (snapshot test).
11. Arabic on every label; RTL; user-entered names in `<bdi>`.

## Verify steps (headless, Playwright via `verify.mjs`, plus API reads)

B6a: (1) `leads-open`: sign in, People shows the two kanban views in the picker, board columns are Arabic and in list order. (2) `leads-stage-move`: create `Verify Probe<ms>` buyer in STARTED, drag to QUALIFIED, reload, still QUALIFIED (state proven by GraphQL read, not the client cache). (3) `leads-seller`: same on the seller board with SHOOT_BOOKED. (4) `person-wish-call`: create a Wish and a booked Call from the Person page cards; after reload both show on the record and on the الطلبات menu table. (5) `today-follow-up`: set `followUpAt` yesterday on a person and a Call with `callAt` today and no outcome; both sections on اليوم list them; set the Call outcome, reload, the call is gone and the follow-up row remains (documents invariant 9). (6) `person-both-roles`: one person with BUYER and SELLER roles and both stages appears on both boards. (7) cleanup: soft-delete all probes, reload, gone.
B6b: (8) `broker-flag`: three group sightings, distinct URLs, one poster, `brokerLikelihood` HIGH; a re-post of URL 1 at a new price keeps `postsSeen = 3`; two posts give MEDIUM, one LOW; the السماسرة view lists the poster. (9) `broker-blocked`: Office BLOCKED and a broker Person in it: `isReplyBlocked` true; Office PARTNER: false (run through the unit table plus a GraphQL read of the live fields). (10) `wish-match`: Wish (SALE, APARTMENT, area X, budget 1M-2M) then Listing in X at 1.5M: one WISH_MATCH task, assigned to `CALL_ASSIGNEE_EMAIL`, on اليوم; non-matching Listing (area Y, 3M, RENT) makes none; a Sighting priced PER_M2 that totals inside the band matches; re-run the sweep, count unchanged. (11) `match-delete-stays`. (12) at-scale numbers (U9).
Unit-test tables: `wishFits` over budget edges (equal to min, to max, null bounds), payment cases, deal type, areas, empty types; `normalizeTotal` three units and null size; `groupOf` on group, page, short-link and empty URLs; `likelihood` 0/1/2/3/4; `isReplyBlocked` 3 roles x 3 relationships.

## Size

U1 ~120 (discarded). B6a: U2 450 + U3 400 + U4 330 + U5 300 = ~1,480 with verify and seed, ~1,200 of it app code: at the limit; if it grows, move consent (#63) and `referredBy` (#67) to B6c. B6b: U6 330 + U7 230 + U8 300 + U9 220 = ~1,080. Whole of #36 in one PR: ~2,560, over the rule. App version 0.13.15 to 0.14.0 (B6a) and 0.15.0 (B6b).

## Product questions for Mohamed (recommended answer first)

1. **One area per wish, or several?** Recommend one (empty = anywhere); two areas means two wishes. Several areas needs a junction object and a clumsy way to enter them.
2. **A booked call is a Call row with no outcome, and Today shows it until you log the outcome. OK, instead of a "booked call time" field on the person?** Recommend yes: nothing to clear by hand. The follow-up date stays a person field you move yourself.
3. **For broker detection, count only Facebook group posts (as #36's done-when says), or every sighting the person posted?** Recommend group posts only: an owner who posts once on a sign or through a referral is not a broker.
4. **A buyer who wants installments and a new Sighting (another office's post, no installment info): notify anyway, marked "التقسيط مجهول", or stay silent?** Recommend notify marked: a wasted glance costs less than a missed buyer.
