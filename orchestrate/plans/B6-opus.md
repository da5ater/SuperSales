# B6 plan, opus runner (2026-12-09)

Goal: B6 (#36) in the `alameen` app so Mohamed can track every lead: who they are, what they want (Wish, طلب), where they stand (stage), and every call, built to a click-through handoff on عقارات الأمين.

Smallest change that meets #36's done-when (buyer with a Wish pops up on a matching Listing; a phone seen in 3 group posts flagged as likely broker; a Leads view by stage in Arabic): stage and lead fields on Person, a Wish object with areas, a Match object written by database-event logic functions, broker signals derived from Sightings, and kanban views. Everything in the app, no core edit.

Base: `/home/mohamed/Personal/alameen-b5`, develop @ 9366f187fe, app 0.13.15. Paths below without a prefix are under `packages/`.

## What I found that changes the brief

1. **An app cannot declare an index on Twenty's Person.** The manifest builds its object map from the app's own `manifest.objects` only (`twenty-server/src/engine/core-modules/application/application-manifest/services/compute-application-manifest-all-universal-flat-entity-maps.service.ts:81-93`), and an index on any other object throws "references unknown object" (same file :202-212). Measured: `company.areaId`, an app-added MANY_TO_ONE on a standard object, has no index in the dev db (pg_indexes on `company` shows only pkey, accountOwnerId, domain, searchVector). The way out is the metadata API: `createOneIndex` (`twenty-server/src/engine/metadata-modules/index-metadata/index-metadata.resolver.ts:56-72`) needs only DATA_MODEL, which the app role already has, and `IndexMetadataService.createOne` has no standard-object restriction, only "MANY_TO_ONE relations only" (`.../index-metadata/services/index-metadata.service.ts:87-135`). So Person indexes go into make-it-ours state, read first and written only when missing, like every other change make-it-ours makes. Unit 1 proves it.
2. **Each app object gets at most 10 declared indexes** (`twenty-shared/src/constants/MaxCustomIndexesPerObject.ts:1`, enforced at the service file above, line 219). That's enough for B6, but it rules out indexing every column.
3. **Unique indexes are not partial on deletedAt.** Measured: `IDX_UNIQUE_…` on `_sighting` is `(postUrlPrimaryLinkUrl, contentHash)` with no WHERE clause. A trashed row still holds its key. For Match that helps: a dismissed match is never re-created.
4. **Kanban groups are not computed for app views.** The API path builds one group per option plus an empty `''` group for a nullable select (`twenty-server/src/engine/metadata-modules/flat-view-group/utils/compute-flat-view-groups-on-view-create.util.ts:18-75`). The manifest path maps only the groups the app declares (`.../converters/from-view-group-manifest-to-universal-flat-view-group.util.ts:5-26`; `twenty-shared/src/application/viewManifestType.ts:45-49,72`). So the app lists every group, in order, with `''` hidden.
5. **Size.** The brief's B6a (all Person fields, Wish, Call, broker, auto-match, views, Today) comes to about 2,300 lines by my count. Below, I cut it at #36's three done-when lines into three PRs.

## Data shape

Record vs derived (#42): **R** = a person types it, and no job ever writes it. **D** = written only by a job or function and labelled as computed. Field keys are API values; labels are Arabic in the code.

### Person (Twenty standard, fields added with `defineField`)

| field | type | R/D | PR | note |
|---|---|---|---|---|
| buyerStage | SELECT null | R | a | STARTED · QUALIFIED · CALL_BOOKED · CALL · FEE_AGREED · VIEWING · DEAL · LOST. Null = not a buyer |
| sellerStage | SELECT null | R | a | STARTED · QUALIFIED · CALL · SHOOT_BOOKED · LISTED · LOST. Null = not a seller |
| source | SELECT null | R | a | AD · POST · GROUP · PAGE_DM · DIRECT_OUTREACH · REFERRAL · SIGN · DAD |
| temperature | SELECT null | R | a | HOT · WARM · RESEARCHING (#62). It replaces #36's "seriousness": the same question asked twice |
| followUpAt | DATE_TIME null | R | a | next contact date (#56) |
| lostReason | SELECT null | R | a | NO_MIDDLEMAN · SELL_MYSELF · REFUSED_FEE · FAMILY_DECISION · BOUGHT_ELSEWHERE · NOT_SERIOUS · WENT_SILENT · OTHER (#58) |
| wishes | O2M → Wish.buyer | | a | |
| matches | O2M → Match.buyer | | a | |
| isBroker, asksALot | BOOLEAN | R | b | confirmed by hand. Likelihood below is the job's guess |
| livesAbroad, moneyReadiness (READY · MUST_SELL_FIRST), viewingMode (VISIT · VIDEO_ONLY), moneyNeededBy (DATE), priceWanted (CURRENCY) | | R | b | #36 buyer and seller fields, #60 |
| firstContactAt, firstReplyAt | DATE_TIME | R | b | #61. The 5-minute rate is a report (#50), not a stored field |
| whatsappConsentAt, whatsappConsentVia, inLeadsGroup, onBroadcastList | | R | b | #63 |
| referredBy (M2O Person) + referrals (O2M) | | R | b | #67 |
| calls | O2M → Call.person | | b | |
| postsSeen, groupsSeen, flatsSeen | NUMBER | D | b | from Sightings where poster = this person |
| brokerLikelihood | SELECT null | D | b | HIGH (≥3) · MEDIUM (2) · LOW (1), counted on flatsSeen (Q3) |

Why there is no `role` select: being a buyer is having a buyerStage, and being a seller is having a sellerStage. A `role` select holding BUYER beside a null buyerStage is a second fact that has to stay in sync with the first (principle Model the Domain). Creating a card in a kanban column sets the stage, so a lead added on the board is already a buyer. Broker and "asks a lot" are not stages, so they are booleans.

Why stage lives on Person and not on Wish (brief Q2): calls, the fee, and "qualified" belong to the person. A buyer with two wishes is one conversation. A stage per Wish would put one person in two columns of the Leads board. Wish gets a `status` that only gates matching. A person who is both buyer and seller has both fields and shows on both boards.

Why the money a buyer has goes on Wish, not Person: #36 lists budget, cash/installments and move-in on both the Person and the Wish. Matching reads the Wish, so the Wish alone holds them.

### Wish (طلب, app object, PR a)

| field | type | R/D | note |
|---|---|---|---|
| name | TEXT | R | e.g. "شقة ٣ أوض الاستاد" |
| buyer | M2O Person, SET_NULL | R | indexed |
| status | SELECT, default ACTIVE | R | ACTIVE · PAUSED · FOUND · DROPPED. Only ACTIVE matches. Indexed |
| dealType | SELECT, default SALE | R | SALE · RENT (RENT budget is per month) |
| propertyTypes | MULTI_SELECT | R | Property.propertyType keys (`objects/property.object.ts:99-105`). Empty = any type |
| wishAreas | O2M → WishArea, junction to Area | R | at least one area is needed before anything matches (see U4) |
| budgetMin, budgetMax | CURRENCY (egp) | R | the budget band |
| paymentMode | SELECT, default EITHER | R | CASH · INSTALLMENTS · EITHER |
| downPaymentMax | CURRENCY | R | #60 |
| installmentYearsMin | NUMBER INT | R | #60 |
| moveInBy | DATE | R | |
| notes | TEXT | R | |

### WishArea (app object, junction, PR a)

`wish` (M2O, CASCADE) and `area` (M2O Area, CASCADE), unique index (wish, area) plus an index on area. `Wish.wishAreas` carries `universalSettings.junctionTargetFieldUniversalIdentifier = WishArea.area`, so Twenty shows the areas themselves on the Wish (`twenty-shared/src/types/FieldMetadataSettings.ts:48-55`; resolved at `twenty-server/src/engine/workspace-manager/workspace-migration/workspace-migration-runner/action-handlers/field/services/utils/from-universal-settings-to-flat-field-metadata-settings.util.ts:39-63`). If the junction display misbehaves, the fallback is the plain O2M list: matching works the same, the page is clumsier. Area gets inverse `wishAreas` (O2M), which is the demand data for #38.

### Match (مطابقة, app object, PR a, all D except status)

| field | type | note |
|---|---|---|
| id | uuid | `uid(\`match.${wishId}.${offerId}\`)`: one Match per (wish, offer), ever |
| name | TEXT | "<buyer> ← <listing or sighting name>", set at creation |
| wish | M2O Wish | indexed |
| buyer | M2O Person | copied from wish.buyer at creation, so the Person page and Today can show it. Indexed |
| listing | M2O Listing null | indexed. Exactly one of listing or sighting is set (invariant 5) |
| sighting | M2O Sighting null | indexed |
| fit | SELECT | EXACT · OVER_BUDGET · PRICE_UNKNOWN (Q1) |
| status | SELECT, default NEW | R from then on: NEW · OFFERED · INTERESTED · NOT_INTERESTED · DISMISSED. The function only ever creates; it never updates a Match. Indexed |

Match is the domain object behind B6c's offered log (#65: add `offeredAt`) and its buyers-waiting count (#66: count of Matches per listing). A Task would hold the alert, but it can't answer "was this one offered" or "how many buyers want this".

### Call (app object, PR b)

person (M2O), wish (M2O null), branch (BUYER · SELLER), channel (CALL · WHATSAPP_CALL · DM · FACE_TO_FACE), scheduledFor (DATE_TIME null: a booked call, #56), outcome (SELECT null: WON · LOST · FOLLOW_UP · NO_ANSWER; empty = booked, not yet held), lengthMinutes, recordingLink (LINKS), recordingConsent, commitment (1–10), magicStatementHeard, objections (MULTI_SELECT, #58 list), emotion (SELECT), scriptVersion, offerVersion, funnelVersion (TEXT, until #51 gives them a home). There is no lead source on Call: it's `person.source` (#59 asks for it, but storing it twice gives it two owners). Indexes: person, scheduledFor, outcome.

### Indexes (#41)

- App objects, via `defineIndex` and `indexOn` (`src/indexes/index-on.ts`): wish.buyer, wish.status, wishArea (wish, area) unique, wishArea.area, match.wish, match.buyer, match.listing, match.sighting, match.status. PR b adds call.person, call.scheduledFor, call.outcome.
- Person, via make-it-ours `createOneIndex`: buyerStage, sellerStage, followUpAt (PR a); referredBy, brokerLikelihood (PR b). Phones primary number is #64's, in B6c.

## Auto-match mechanism (proved in source, U1 proves it live)

- The SDK accepts `databaseEventTriggerSettings: { eventName, updatedFields? }` on `defineLogicFunction` (`twenty-sdk/src/sdk/define/logic-functions/define-logic-function.ts:37-41`; type at `twenty-shared/src/application/logicFunctionManifestType.ts:11,25-28`; the SDK's own example app has `postCard.created` at `twenty-sdk/src/cli/__tests__/apps/rich-app/__integration__/app-dev/expected-manifest.ts:1656`).
- Every record write batch queues `CallDatabaseEventTriggerJobsJob` (`twenty-server/src/engine/api/graphql/workspace-query-runner/listeners/entity-events-to-db.listener.ts:101-107`). That job reads the workspace's own logic functions (`.../triggers/database-event/call-database-event-trigger-jobs.job.ts:31-45`) and matches `eventName` against `object.op`, `*.op`, `object.*` and `*.*` (:80-96). It queues payloads in chunks of 20 with `retryLimit: 3` (:66-77).
- One payload per record (`.../database-event/utils/transform-event-batch-to-event-payloads.ts:23-40`). `updatedFields` filters only `updated` events; created and deleted pass through (:56-61). So `eventName: 'listing.*'` with `updatedFields: ['property','askingPrice','dealType','status','downPaymentPercent','installmentYears']` covers creation and the edits that change a fit in one function.
- Relation edits show up under the field name (`property`), not the join column (`twenty-server/src/engine/core-modules/event-emitter/utils/object-record-changed-values.ts:77-90,108-131`). An update that changes nothing emits no event (`twenty-server/src/engine/twenty-orm/utils/format-twenty-orm-event-to-database-batch-event.util.ts:124-135`).
- The payload is `{ name, workspaceId, objectMetadata, recordId, properties: { before, after, updatedFields, diff } }` (`twenty-shared/src/database-events/database-event-payload.type.ts:40-47`, `object-record.base.event.ts:3-16`).
- The 20 payloads of a chunk run concurrently (`Promise.all`, `twenty-server/src/engine/core-modules/logic-function/logic-function-trigger/jobs/logic-function-trigger.job.ts:26-38`). A driver failure rethrows (`.../logic-function-executor/logic-function-executor.service.ts:138-160`), so the queue retries the whole chunk. That makes each handler idempotent by necessity, not by taste.
- A function can carry a cron trigger and a database trigger together: they are separate columns (`twenty-server/src/engine/metadata-modules/logic-function/logic-function.entity.ts:79-83`; cron reads only its own column at `.../triggers/cron/cron-trigger.cron.job.ts:66`). PR b's broker function uses this for event updates plus a nightly rebuild.

**Four thin trigger files, one runner.** `listing.*`, `sighting.*` (updatedFields property, price, priceUnit, dealType), `wish.*` (status, dealType, propertyTypes, budget fields, paymentMode, downPaymentMax, installmentYearsMin) and `wishArea.*` each call `runMatch({ offers?, wishes? })` in `src/jobs/match-run.ts`:

1. Read the offer side: the one listing or sighting, or for a wish event every AVAILABLE SALE/RENT listing plus every sighting with `seenAt` in the last 30 days, with property type, area and size. Read the wish side: the one wish, or for an offer event every ACTIVE wish with its areas. `readAll`, 200 per page (`src/jobs/api.ts:183,231-246`).
2. `fits = pairs.filter(matchFit)`, pure.
3. `readByIdsWithDeleted('matches', ids)` (`src/jobs/api.ts:249-255`) and drop the ids that already exist, live or trashed.
4. `createMany('Match', …)` in chunks of 200. If a create fails on a primary-key conflict (two events computed the same pair at once), read again and create the remainder once. This follows the freshness job's deterministic-id pattern (`src/logic-functions/listing-freshness.logic-function.ts:42-48,70-92`).
5. Log `{ read, created, apiCalls, ms }` like the existing jobs (:157-165).

No handler writes the object it listens on, so there is no event loop: Match writes fire `match.created`, which nothing listens to.

**The rule (`src/jobs/match.ts`, pure)**, with `matchFit(wish, offer) → 'EXACT' | 'OVER_BUDGET' | 'PRICE_UNKNOWN' | null`:
- wish ACTIVE with a buyer. Offer: a listing with status AVAILABLE, or a sighting. The offer has a Property.
- dealType equal (RENT never meets SALE).
- property.propertyType in wish.propertyTypes, or wish.propertyTypes is empty.
- property.area in the wish's areas. A wish with no area matches nothing yet: the UI creates the Wish before its areas, so "empty = anywhere" would flood the first event with matches.
- Price: the offer's total in EGP, from listing.askingPrice, or for a sighting via `normalizePerM2` × size (`src/jobs/market.ts:7-25`, QIRAT_M2 = 175). Within [budgetMin, budgetMax] gives EXACT. Up to 10% over budgetMax gives OVER_BUDGET. An unknown price gives PRICE_UNKNOWN (Q1). Otherwise null.
- Payment: wish INSTALLMENTS against a listing needs `downPaymentPercent` set. If downPaymentMax is set, down payment = percent × price ≤ downPaymentMax. If installmentYearsMin is set, `installmentYears` ≥ it. A sighting carries no installment terms, so payment is not checked there (Q1).

**The alert:** a new اليوم section مطابقات جديدة (Match, status NEW, newest first: name, buyer, fit, listing or sighting) is one view plus one entry in `src/today/sections.ts:14-21`. The buyer's page gets a tab طلبات with wishes and matches, like `src/page-layouts/person-market-tab.page-layout-tab.ts`. No push (Q2).

## Broker detection (PR b)

- "Seen" is stored on Sighting already: `Sighting.poster` (M2O Person, `src/objects/sighting.object.ts` poster field) with `postUrl` and `property`. A person stands for the phone: #64 (B6c) keeps one Person per phone. There is no phone column on Sighting, and none is needed.
- A pure `brokerSignals(sightings)` gives postsSeen = distinct (postUrl or id), groupsSeen = distinct group ids parsed from `facebook.com/groups/<id>/` in postUrl, and flatsSeen = distinct propertyId, where each sighting without a property counts as its own flat. Likelihood is read off flatsSeen (Q3).
- `broker-signals` logic function: `sighting.*` (updatedFields poster, property, postUrl) recomputes before.posterId and after.posterId. Its nightly cron (03:30) recomputes every poster, which is the backfill on first install and the repair for any missed event (#42). It writes the four fields only where they changed, guarded like `updateByValue` (`src/jobs/api.ts:270-292`).
- Blocked is read, not stored: a pure `replyBlocked(person, office)` = office.relationship = BLOCKED, or (isBroker or brokerLikelihood = HIGH) and office.relationship ≠ PARTNER. The office is the standard `person.company` (indexed `companyId`, measured). Vivia calls it when Vivia exists. A stored copy would need a `company.updated` trigger to stay true, and nothing reads it yet.
- A view الوسطاء on People: isBroker = true OR brokerLikelihood in (HIGH, MEDIUM), sorted by flatsSeen descending, with company in the columns.

## Leads views (PR a)

- People KANBAN المشترين: `mainGroupByFieldMetadataUniversalIdentifier = buyerStage`, `groups` for the 8 options in order plus `''` hidden, a filter "buyerStage is not empty", card fields temperature, source, followUpAt, and a `kanbanAggregateOperation` count. `views/columns.ts` grows a `kanbanGroups(key, fieldId, keys)` helper. The view is on Twenty's Person object, like `today-calls-due` is on Task.
- People KANBAN البايعين the same way on sellerStage.
- Wishes table الطلبات plus a nav item between العروض and الناس (B10's menu order).
- اليوم section متابعات النهارده: Person, followUpAt in the past or today (OR group, as in `views/today-calls-due.view.ts`), neither stage LOST.

## Units, PR B6a (≈1,500 lines without the snapshot; app 0.13.15 → 0.14.0)

Each unit ends in a check. No unit starts until the one before it is green (principle Sequence Work into Verifiable Units).

**U1, blocking spike (throwaway branch, ~120 lines, not merged).** The riskiest mechanism, on the dev stack:
(a) a `listing.*` function with updatedFields logs its payload. Create a listing in the UI, create one with the app token, link its property, change its name. Expect three runs, the last one filtered out, and `updatedFields` contains `property`.
(b) A function that writes a Task does not trigger itself.
(c) Run the same payload twice with `executeOneLogicFunction`. The second run writes nothing.
(d) make-it-ours calls `createOneIndex` on `person.buyerStage` with the app token. pg_indexes shows it, and a second run makes no call.
(e) One function with both a cron and a database trigger registers both (`findManyLogicFunctions`).
Check: all five recorded with log lines and query output in the PR. **Stop if** (a) fails: the fallback is a `*/5 * * * *` cron sweep over listings and sightings with `updatedAt` after the last run, same `runMatch`, same ids. If (d) fails: no Person indexes. State it in the PR with EXPLAIN ANALYZE timings at 10,000 people, and leave #41's exception to Mohamed.

**U2, data shape (~560).** ids.ts keys; Person fields (buyerStage, sellerStage, source, temperature, followUpAt, lostReason, wishes, matches); Wish, WishArea and Match objects; Area.wishAreas; 9 app indexes; Person indexes in make-it-ours `state.ts` + `plan.ts`. Check: `yarn lint && yarn typecheck && yarn test` (the snapshot shows only new ids); `app.sh` installs 0.14.0; `app.sh --check` is clean; pg_indexes lists every index; a second make-it-ours run writes nothing.

**U3, match rule (~230 with tests).** `src/jobs/match.ts`: `offerTotal`, `matchFit`, `matchId`. Check: a vitest table covering type empty/hit/miss, area hit/miss/none, SALE vs RENT, EXACT / OVER_BUDGET at +10% / just past +10% / PRICE_UNKNOWN, PER_M2 and PER_QIRAT sightings, INSTALLMENTS against cash-only, down payment over the cap, too few years, PAUSED wish, RESERVED listing.

**U4, match functions and alert (~330).** `src/jobs/match-run.ts` plus four trigger files, the Today view and section, the Person tab. Check, live through the API: wish (area A, APARTMENT, 1–2M) then a listing on an A apartment at 1.9M gives one Match EXACT. Changing the price to 2.1M adds none (same pair). Trashing the Match and editing the price again adds none. A RENT listing, an area-B listing and a PAUSED wish give none. A sighting at PER_M2 × 100 m² inside the band gives one. Adding area B to the wish with a WishArea matches the area-B listing. Perf: 500 ACTIVE wishes against one new listing, then one new wish against 500 listings; report apiCalls and ms for each (#41), as `jobs-at-scale.mjs` does.

**U5, Leads views and Today (~220).** The two kanbans, the Wishes table and nav item, the follow-ups section. Check: `app.sh --check` is clean, and the verify steps below pass.

**U6, verify, sample and docs (~180).** Steps in a new `.claude/skills/verify/leads.mjs`; `seed.mjs` gains 1 sample buyer with a wish (عينة, +2010999900xx, fixed `a1a00000-…` ids) whose wish matches the seed's sample listing; README and `features/leads.md`. Check: the full `verify.mjs` run is green.

## Later PRs

- **B6b (~950):** Call object and its indexes, Person fields marked b, broker detection (function, view, `replyBlocked`), اليوم مكالمات العملاء (Call outcome empty and scheduledFor today or past). Its done-when is #36's broker line: a phone in 3 group posts on 3 flats → HIGH, and in the الوسطاء view after reload.
- **B6c:** #57 reminder chain and silent-lost timer (cron on followUpAt and stage age; tasks with new taskKinds), #64 one Person per phone (unique index via make-it-ours plus merge), #65 `Match.offeredAt`, #66 buyers waiting (Match count on Listing/Property, D), #68 nurture list.

## Invariants (reviewer checks these first)

1. One Match per (wish, offer), ever: the id is `uid(match.<wishId>.<offerId>)`, so a trashed Match is never re-created and no function updates a Match. Test: the same event twice, and two events for one pair, end with one row.
2. No handler writes the object type it listens on. The match functions write only Match; the broker function writes only the Person's four D fields.
3. Functions and jobs never write an R field (stage, source, temperature, followUpAt, isBroker, status).
4. The match rule is one pure function used by all four triggers. Wrappers only read, filter and create.
5. A Match has exactly one of listing and sighting.
6. RENT and SALE never match each other.
7. buyerStage holds only buyer keys and sellerStage only seller keys. Each kanban declares its groups in option order with `''` hidden.
8. Every new relation and filter field is indexed: app objects via `defineIndex` (≤10 per object), Person via make-it-ours `createOneIndex`, read first, idempotent, and reported by `app.sh --check`.
9. Writes go in chunks of 200, and one U4 perf run goes past 200 matches.
10. No query leaves the workspace: the functions use only `TWENTY_APP_ACCESS_TOKEN` (`src/jobs/api.ts:1-3`), and the database trigger reads only the event's workspace functions (call-database-event-trigger-jobs.job.ts:31-35).
11. A `uid()` key never changes, and no field is renamed in one version (README).
12. Sample data ends in (عينة) and uses only +2010999900xx.

## Verify steps (headless, `leads.mjs`)

- `leads-buyers-kanban`: People → المشترين → a card created in column "اتواصل" with name `Verify Lead<ms>` → reload → card still in that column → buyerStage set to QUALIFIED in the record → reload → card in مؤهل. A GraphQL read confirms buyerStage = QUALIFIED.
- `leads-sellers-kanban`: the same on البايعين, checking that the person is absent from المشترين.
- `wish-with-areas`: create a Wish in the UI for the probe person (type شقة, area = sample area, 1–2M) → reload → the areas show on the Wish.
- `wish-auto-match`: a listing on the sample apartment at 1.9M through the API → poll Match for up to 30 s → exactly 1 row, fit EXACT → اليوم after reload shows مطابقات جديدة with the probe's name in `<bdi>` text → price edited to 2.05M → still 1 row, fit unchanged → Match trashed, price edited again → 0 live, 1 trashed.
- `wish-no-match`: a RENT listing and an other-area listing → no Match for the probe wish after 30 s. The step waits for a same-run control match, so the negative is not just a slow worker.
- `sighting-match`: a sighting at PER_M2 inside the band → 1 Match with sighting set and listing null.
- `today-follow-ups`: the probe's followUpAt set to yesterday → اليوم shows it under متابعات النهارده after reload. Setting buyerStage = LOST removes it.
- `person-indexes`: read-only psql shows the 3 Person indexes, and `app.sh --check` passes.
- `cleanup-leads`: probes trashed, and after reload they're gone from the server's answer.
- Numbers for the PR (#41): the U4 perf runs, plus EXPLAIN ANALYZE of the follow-ups filter before and after the followUpAt index at 10,000 people (`jobs-at-scale.mjs`-style create, then clear).

## Questions for Mohamed (max 4, each with my recommended answer)

1. **Which offers pop up?** Recommended: a listing up to 10% over the budget shows as "فوق الميزانية". A post with no price ("السعر على الخاص", which is common) shows as "السعر مش معروف". A post never knows installment terms, so it shows for installment buyers too. You then judge on the call. The other choice is exact budget only, which is quieter but misses negotiable flats and no-price posts.
2. **How does the match reach you?** Recommended: the مطابقات جديدة section at the top of اليوم and the buyer's page tab, with no phone or desktop push for now. A push needs the B4 desktop shell or Vivia's WhatsApp, so it waits for those.
3. **Broker likelihood counts what?** Recommended: different flats posted (3+ flats high, 2 medium, 1 low), not posts. An owner who reposts one flat in five groups stays low, which matches "1 = often an owner". #36's done-when then reads "a phone that posted 3 different flats".
4. **A seller's price before there is a Listing:** Recommended: a "السعر اللي عايزه" field on the person during intake. Once listed, the Listing's صافي للمالك is the number that counts, and the person's field is left as history. The other choice is to create the Listing at intake with a new status مسودة, so there is one place for the price but one more Listing status to remember.

## Principles applied

- **Model the Domain:** no `role` select beside the stages; Match as an object rather than a Task; exactly-one-of offer as an invariant.
- **Make Operations Idempotent:** deterministic Match ids with trashed rows counted as existing; the broker job reruns from scratch for a poster and writes only differences.
- **Sequence Work into Verifiable Units:** U1 is a blocking spike with a named fallback for each failure, and every unit ends in a command or a live check.
