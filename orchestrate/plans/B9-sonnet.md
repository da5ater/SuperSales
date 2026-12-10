# B9 plan, sonnet runner (2026-12-09)

Goal: B9 (#45) in the `alameen` Twenty app so each Listing is the one complete record Vivia answers from: photos by shot, edited videos, posts with links, Q&A and a readiness checklist, with a code boundary that keeps private facts and internal media out of anything Vivia sees.

Smallest change that meets #45's three done-when lines: 5 objects, a sayable/private registry with one pure `buildViviaContext`, a stored readiness label on Listing kept by functions, tables on the Listing page, and one media function (checksum, dedupe, sharp thumbnail). No core edit, no front component in the first three PRs.

Base: `/home/mohamed/Personal/alameen-b9`, develop @ e0bb60e2a9, app 0.13.15. Paths without a prefix are under `packages/`; `app/` means `packages/twenty-apps/alameen`.

## What I found that changes the brief

1. **sharp cannot be imported the normal way, but a computed dynamic import works.** The SDK bundles logic functions with esbuild `bundle: true` and externalizes only Node builtins and `twenty-client-sdk` (`twenty-sdk/src/cli/utilities/build/common/esbuild-watcher.ts:18-39,161-167`, same list in `build-application.ts:77`). There is no per-app external list. Measured with esbuild 0.28 and sharp 0.33.5 under node 24 (script in my scratchpad): `import sharp from 'sharp'` bundles without error (sharp's JS is inlined, 225 KB) and then fails at run time with "TypeError: A boolean was expected". `const name = 'sharp'; (await import(name)).default` bundles to 268 bytes and ran: a 200x100 PNG came back as a 66-byte WebP. At run time the local driver symlinks the deps layer's `node_modules` next to the handler (`twenty-server/src/engine/core-modules/logic-function/logic-function-drivers/drivers/local/services/local-child-process-runner.service.ts:17-58`). That layer is `yarn workspaces focus --all --production` on the app's own `package.json` + `yarn.lock` (`.../local/services/local-layer-manager.service.ts:34-75`, `.../application/application-package/utils/copy-yarn-engine-and-build-dependencies.ts:23-45`). So `sharp` goes in `dependencies`, gets installed on the server's own platform, and is loaded by the computed import. The server has no sharp of its own (`twenty-server/package.json` has none), so there is no core fallback.
2. **A FILES upload is two steps with no hook.** The client calls `uploadFilesFieldFile[ByUniversalIdentifier]` (multipart GraphQL on /metadata), which stores the bytes as a temporary `file` row and returns a `fileId` (`twenty-server/src/engine/core-modules/file/files-field/services/files-field.service.ts:64-98`). Then the record is created with `file: [{ fileId, label }]`, and the files-field sync flips the row to permanent (`twenty-server/src/engine/twenty-orm/field-operations/files-field-sync/files-field-sync.ts:514-571`). `FileEntity` has no checksum column (`.../file/entities/file.entity.ts:26-65`), and the value is validated as `{ fileId, label }` only (`.../validate-files-field-or-throw.util.ts:15-19`). So the checksum cannot be stopped at upload. It has to be computed after the record exists.
3. **The only thing that deletes the stored bytes is a destroy.** `FilesFieldDeletionListener` reacts to `DESTROYED` only (`.../files-field/listeners/files-field-deletion.listener.ts:36`); a soft delete keeps the file. The app role today has no destroy (`app/src/roles/default.role.ts:21-22`), so "same photo twice keeps one file" needs `canDestroyObjectRecords` on Media only.
4. **An app can upload a file by itself.** The generated client has `uploadFile(buffer, filename, contentType, fieldMetadataUniversalIdentifier)` (`twenty-sdk/src/cli/utilities/client/twenty-client-template.ts:200-256`), gated by the UPLOAD_FILE flag (`files-field.resolver.ts:49-50`). The role must add `SystemPermissionFlag.UPLOAD_FILE` (`twenty-sdk/src/sdk/define/index.ts:141`). A signed file URL needs no header, only `?token=` (`file-by-id.guard.ts:25-47`), but it is built from SERVER_URL (`file-url.service.ts:58-60`); the function must keep only the path and query and fetch them from `TWENTY_API_URL`.
5. **A relation table widget can filter by the current record and by a select, and "+" pre-fills from the filters.** The Property page already does this for sightings (`app/src/views/price-history.view.ts:18-38`, `page-layouts/property-record-page.page-layout.ts`). The widget is a record table over the view, with the current record id as the only dependency (`twenty-front/src/modules/page-layout/widgets/field/components/FieldWidgetRelationTable.tsx:36-60`; `object-record/record-filter/contexts/RecordFilterValueDependenciesContext.ts`). `buildRecordInputFromFilter` copies a relation filter to `<field>Id` and an equal filter to the field (`twenty-front/src/modules/object-record/record-table/utils/buildRecordInputFromFilter.ts:29-56`). So a table filtered `listing = current` and `kind IS PHOTO` creates a photo already on the Listing. The consequence: a Listing page can only list Media whose `listing` is that Listing. It cannot reach photos through `listing.property`. This decides the data shape (Q4 below).
6. **Reserved and taken names.** `type` is a reserved metadata keyword (`twenty-shared/src/metadata/constants/reserved-metadata-name-keywords.constant.ts`) and `position` is a default field on every object, so the brief's `order` and Post `type` become `sortOrder` and `postType`.
7. **FILES fields cannot be unique** (`twenty-sdk/src/sdk/define/fields/validate-fields.ts:40-49`). So the checksum is its own TEXT column, which is what the brief had.
8. **One database trigger per function** (`databaseEventTriggerSettings` is a single `{ eventName, updatedFields }`, per B6-opus). Readiness needs a listing, a property and a media trigger, so it is one runner plus three thin files, like B6's match functions. A cron and a database trigger can sit on the same function.
9. **Size is about 2,650 lines**, so the cut below is three PRs, plus an optional fourth if Mohamed wants real thumbnails in a gallery.

## Challenges to the brief's data shape

- **Photos live on the Listing for Vivia, not on the Property.** #44 says Media links to a Property and optionally a Listing. Finding 5 means a Listing page cannot show Property-linked photos without a front component. And "which listing does a photo count for" is ambiguous when a flat has two listings. Rule: `Media.property` is the library (raw clips, papers, floor plan, anything before a listing exists); `Media.listing` is the published set. Only Media with `listing` set count for readiness and reach Vivia. The cost is one attach step (set `listing`, or upload straight on the Listing page, which pre-fills it). A relisted flat re-points its media. Open question 2.
- **`orientation` is not stored.** It is a function of width and height, which sharp reads anyway. Storing it is a second fact to keep in sync. `widthPx` and `heightPx` are derived fields instead.
- **No Q&A `status` and no `answeredAt`.** Open is "answer is empty". A status select beside an answer text would be two facts. The to-do for Mohamed is a Today section over `answer IS EMPTY`. Time to answer comes from the record's audit timeline.
- **Post stat has `capturedOn` (DATE), not `capturedAt`,** with a unique index (post, capturedOn): one snapshot per post per day, so the nightly pull is idempotent. `source` (PAGE_API or MANUAL) separates pulled rows from hand-typed group stats, so "append-only derived" stays true.
- **Media send needs `externalMessageId`** (unique), the idempotency key #42 asks for on every WhatsApp delivery.
- **Post to Media is one M2O (`Post.media`, the main file), not a junction.** A carousel loses its other slides. PostMedia (junction, ~60 lines) is added when carousels are tracked; it is additive.
- **Content-engine Short:** when that object exists its piece adds `Media.short` and `Post.short` (M2O, nullable) with the inverse on Short. Nothing here blocks it.
- **Send copy:** WhatsApp Cloud API images are JPEG or PNG up to 5 MB (inferred from Meta's docs, not verified here), so Vivia will need a JPEG ≤1600 px copy, not the WebP thumbnail and not a 12 MP original. Not in B9 (Vivia sending is out of scope); one more FILES field `sendCopy`, written by the same function, when the send piece lands. Open question 4.

## Data shape

R = a person types it, no function writes it. D = written only by a function and labelled "محسوب". Keys are API values, labels Arabic in code. Every relation field is indexed.

### Media (وسائط, `media`/`medias`)

| field | type | R/D | note |
|---|---|---|---|
| name | TEXT | R | label identifier |
| file | FILES (max 1) | R | the upload |
| thumbnail | FILES (max 1) | D | WebP, 480 px long edge, written for any file sharp can decode |
| kind | SELECT, default PHOTO | R | PHOTO · RAW_CLIP · EDITED_VIDEO · DESIGN · DOCUMENT · VOICE_NOTE |
| stage | SELECT null | R | RAW · EDITED · PUBLISHED |
| shot | SELECT null | R | LIVING_ROOM · KITCHEN · BATH · VIEW · STREET · BUILDING · PAPERS. Option order is display order |
| sortOrder | NUMBER INT null | R | inside a shot |
| durationSeconds | NUMBER null | R | video and audio; the render pipeline sets it on create later |
| widthPx, heightPx | NUMBER INT null | D | from sharp for images |
| visibility | SELECT, default INTERNAL | R | PUBLIC · INTERNAL. Only a person sets PUBLIC |
| descriptionAr | TEXT null | R | the AI draft will go into its own D field later; this one is what Mohamed approved |
| checksum | TEXT null, unique | D | sha256 hex of the bytes. NULL = not processed yet |
| whatsappMediaId, whatsappMediaExpiresAt | TEXT / DATE_TIME null | D | cache for the send piece; created now so that piece adds nothing |
| property | M2O Property, SET_NULL | R | the library link. Indexed |
| listing | M2O Listing, SET_NULL | R | the published set. Indexed |
| post | O2M inverse of Post.media | | |
| sends | O2M inverse of MediaSend.media | | |

Indexes (app limit 10 per object, `twenty-shared/src/constants/MaxCustomIndexesPerObject.ts:1`): `listing`, `property`, `checksum` unique, `kind`. Unique indexes ignore deletedAt (B6-opus finding 3), so see invariant 5.

### Post (منشور, `post`/`posts`), all R

name; listing M2O (indexed); media M2O (indexed); channel SELECT (FACEBOOK_PAGE · INSTAGRAM · TIKTOK · WHATSAPP_STATUS · FACEBOOK_GROUP); postType SELECT (REEL · PHOTO · CAROUSEL · TEXT · GROUP_POST); url LINKS; externalPostId TEXT null; postedAt DATE_TIME; caption TEXT; ctaKeyword TEXT. Unique (channel, externalPostId): NULLs never collide, so hand-pasted group posts are fine. Inverse `stats` O2M.

### Post stat (إحصائية, `postStat`/`postStats`), append-only

post M2O CASCADE (indexed); capturedOn DATE; source SELECT (PAGE_API · MANUAL); reach, plays, watchTimeSeconds, comments, shares, dms NUMBER INT null. Unique (post, capturedOn). No function in B9 writes it; the nightly pull is the scheduler piece.

### Listing Q&A (سؤال وجواب, `listingQa`/`listingQas`), R

listing M2O (indexed); question TEXT; answer TEXT null; askedAt DATE_TIME default now; askedBy M2O Person null (Vivia sets it later). Index on (listing). Open = answer empty.

### Media send (إرسال, `mediaSend`/`mediaSends`), append-only

media M2O (indexed); person M2O (indexed); channel SELECT; sentAt DATE_TIME; externalMessageId TEXT unique; repliedWithin24h BOOLEAN null, D (the inbox piece sets it; NULL = not known yet). Written by Vivia later; no UI in B9 beyond the Media page's card.

### Listing, added with `defineField` in separate files, so `listing.object.ts` stays untouched (B6a also edits it)

| field | type | R/D | note |
|---|---|---|---|
| viviaReady | BOOLEAN, default false | D | label "جاهز لفيفيا (محسوب)" |
| missingItems | MULTI_SELECT null | D | the checklist: AREA · PRICE · SIZE · ROOMS · FLOOR · FINISHING · PAPERS · SHOT_LIVING_ROOM · SHOT_KITCHEN · SHOT_BATH · SHOT_VIEW · SHOT_BUILDING · EDITED_VIDEO · NOT_CONFIRMED, Arabic labels like "ناقص: صورة المطبخ" |
| media, posts, qas | O2M inverses | | |

Its ids go in their own const in `ids.ts` (like `PERSON`), not in the `LISTING` field list, so B6a's edit of the list does not collide.

## Answers to the six questions

### 1. sharp thumbnail

- Run it in `media-process`, an app logic function, with the computed dynamic import from finding 1. Add `"sharp": "^0.33.5"` to `app/package.json` `dependencies`, commit the `yarn.lock`. The manifest test already runs `appBuild`, so it proves the bundle step; the spike proves the run step.
- Memory (7 GB machine): `sharp.cache(false)`, `sharp.concurrency(1)`, `failOn: 'none'`, `.rotate()` for EXIF, skip images over 40 MB. One function run is one child process, so the memory is freed on exit. The hash is streamed (`crypto` is a builtin, so it is external and fine), so only an image's bytes are held, never a 100 MB video.
- Where it lives: a second FILES field `thumbnail` on the same Media record, uploaded with the generated client's `uploadFile(..., MEDIA.field.thumbnail)` and attached with one update. The upload must name the thumbnail field's id, or the sync rejects it (`files-field-sync.ts:431-445`).
- Lambda driver, later: the deps layer is built by a yarn-install Lambda (`.../drivers/lambda/services/lambda-layer-manager.service.ts:135-146`), so the sharp binary must match that Lambda's CPU. Not a B9 problem; noted for the SaaS move.
- Fallback if the spike's run step fails: a sidecar `alameen/dev/thumbs.mjs` (outside `packages/`) that polls Media with no thumbnail through the workspace API key and writes the thumbnail. Cost: a second process on a 7 GB desktop and a place in the B4 shell. Not the client (no sharp in the browser path we own) and not core (a core edit).
- Videos get no thumbnail in B9; a poster frame needs ffmpeg and belongs to the render pipeline.

### 2. Same photo twice keeps one file

- The only place that sees the bytes is after the record exists (finding 2). I reject an HTTP route we own: the function payload is JSON, so the bytes would be base64 and the UI's native upload would bypass it anyway.
- `media-process` runs on `media.created` and on `media.updated` with `updatedFields: ['file']`. Created and deleted events pass through the `updatedFields` filter (B6-opus, `transform-event-batch-to-event-payloads.ts:56-61`).
  1. Read the Media with its signed file URL. If `checksum` is already set, return (a rerun does nothing).
  2. Stream the bytes through sha256.
  3. Look up Media with this checksum, trashed ones included (`readByIdsWithDeleted` style, `app/src/jobs/api.ts:98-105`). If the holder is another live record: this one is the duplicate. Destroy it (the listener then deletes the file), and create one Task "صورة مكررة اتشالت: <name>" targeting the kept Media, with a deterministic id `uid('mediaDuplicate.<newMediaId>')`. Its taskKind needs one option, DUPLICATE_MEDIA, in `fields/task-kind.field.ts` (a one-line change B6 also makes to that list; keep it one line).
  4. Otherwise write the checksum (and dimensions) in one update guarded by `checksum IS NULL`. The unique index decides a race: the loser's write throws, the handler looks up again, finds the winner and takes step 3. The queue retry (3, `call-database-event-trigger-jobs.job.ts:66-77`) also converges.
  5. If the file decodes with sharp and the record has no thumbnail, upload and attach it.
- What the user sees: the second upload's row appears in the table, then goes within seconds, and a Task says which Media was kept. Typed fields on the duplicate (shot, description) are lost; the function runs seconds after create, so usually there are none. It never merges them onto the first, because functions never write what a person typed. Open question 3.
- Unique index per workspace: Twenty gives each workspace its own schema, so one unique index on `checksum` is per workspace by construction. It is not enough alone: it ignores deletedAt, so a trashed Media would block re-uploading the same photo. Fix: a `media.deleted` trigger sets that row's checksum to NULL (a derived field, and Postgres lets NULLs coexist), and the nightly sweep treats rows with NULL checksum as unprocessed, including a restored one (a restored Media whose bytes match a live one is then destroyed like any duplicate). Spike item (d) proves that updating a trashed row works; if it does not, drop the unique index, keep the lookup, and add a nightly dedupe pass over equal checksums (destroy the newer). The cost is a seconds-wide race that the pass repairs.
- Unprocessed Media (checksum NULL) never reach Vivia (invariant 3), which covers the seconds before the function runs.

### 3. Readiness

- Stored, written by functions, not read at view time. Reasons: views and the Today "listings missing items" section need to filter on it (`app/src/today/sections.ts:7-9` already plans that section), and a front component would be a second implementation of the rule in another runtime.
- The rule is one pure function, `readiness(listing, property, media, now)` in `app/src/vivia/readiness.ts`, returning the missing keys. The stored fields are a cache of it. `buildViviaContext` calls the same function, so Vivia never depends on a stale cache.
- Where the inputs live today:
  - Listing: price (`askingPrice`, for rent the monthly price), `lastConfirmedAt`, `status`.
  - Property: area, `sizeM2`, `rooms`, `floor` (0 is ground, so only null is missing), `finishing`, `licenceStatus`.
  - Papers status = `licenceStatus` is set. Whether `papersCheckedAt` must also be set is open question 5.
  - Media: public, processed, `listing` = this Listing: the five shots each have at least one PHOTO (this implies at least 5 photos), at least one PUBLIC EDITED_VIDEO.
  - Confirmed within 30 days: `lastConfirmedAt` ≥ `staleBefore(now)` (`app/src/jobs/freshness.ts`, `UNCONFIRM_DAYS`). Status is not a missing item: the context has its own `status` gate.
- Triggers, all calling `runReadiness({ listingIds? })`:
  - `listing.*` with `updatedFields: [property, askingPrice, dealType, lastConfirmedAt, status]`;
  - `property.*` with `[area, sizeM2, rooms, floor, finishing, licenceStatus]` (resolve its listings);
  - `media.*` with `[listing, kind, shot, visibility, checksum]` (recompute `before.listingId` and `after.listingId`; created, deleted and restored pass through);
  - a nightly cron at 06:10 worker local time (after freshness at 06:00) over every listing: the repair for missed events and the only thing that notices the 30th day passing.
- The runner reads 200 per page, computes, and writes only listings whose `viviaReady` or `missingItems` differ, with `updateByValue` and a guard (`app/src/jobs/api.ts:111-132`).
- No loop: the listing trigger's `updatedFields` list excludes `viviaReady` and `missingItems`, and `media-process` writes checksum, which the media trigger lists, so it does re-run readiness once, intentionally; readiness writes only Listing.

### 4. Record page (Arabic, RTL, widget list)

Listing page, `app/src/page-layouts/listing-record-page.page-layout.ts`:

| tab | widget | content |
|---|---|---|
| الرئيسية | FIELDS (existing view) | `viviaReady` and `missingItems` first (the checklist as chips), then the existing fields |
| الرئيسية | relation cards (existing) | العقار, المالك |
| الصور | FIELD relation TABLE over `Listing.media`, view `listing = current` and `kind IS PHOTO`, sort shot ASC (a Postgres enum sorts in option order) then sortOrder | name, shot, sortOrder, visibility, thumbnail, file, descriptionAr |
| الفيديو والتصاميم | same relation, `kind IS [EDITED_VIDEO, DESIGN]` | name, kind, stage, durationSeconds, visibility, file |
| المنشورات | FIELD relation TABLE over `Listing.posts`, newest first | name, channel, postType, postedAt, url, ctaKeyword |
| الأسئلة | FIELD relation TABLE over `Listing.qas`, open (answer empty) first | question, answer, askedAt |
| النشاط, المهام, الملاحظات, الملفات | existing canvas tabs | |

Other pages: record pages for Media (cards property, listing, post, sends), Post (listing, media, stats) and Q&A (listing), by `recordPage()`; nav items الوسائط, المنشورات, الأسئلة; table views الوسائط بدون عقار أو عرض (both links empty) and an open-questions Today section; one entry each in `today/sections.ts`.

What it does not do: a table shows files as Twenty's file chips with a preview on click, not an image grid. A real gallery by shot with `<img>` thumbnails is a front component (the SDK has one, `twenty-sdk/src/sdk/define/front-component`) and would be a fourth PR (~350 lines, a remote-dom build I cannot try without the stack). All text there would carry names in `<bdi>`; the first three PRs render no custom HTML, so there is no `<bdi>` to forget. Open question 6.

### 5. The Vivia privacy test

- **Where the classification lives:** `app/src/vivia/sayable.ts`, one typed registry per object (Listing, Property, Media, Listing Q&A): `{ [fieldName]: { say: boolean; why: string } }`. Default for any doubt is `say: false`.
- **Exhaustiveness, two layers.** (a) Type level: `satisfies Record<keyof typeof LISTING.field | keyof typeof LISTING_B9.field, Entry>` (and the same for PROPERTY and MEDIA), so a field added to `ids.ts` without a class fails `yarn typecheck`. (b) Test level, because a field can also arrive by `defineField` in a branch we cannot see (B6a adds Listing relations): a spec reads the built manifest the way `manifest.spec.ts` does and fails if any field of those four objects has no registry entry or any entry names no field.
- **The boundary is an allowlist, not a deny list.** `buildViviaContext({ listing, property, media, qa, now })` is pure (no I/O) in `app/src/vivia/context.ts`. It copies only fields whose entry says `say: true`, and any extra key on the input row is dropped. It returns: sayable Listing and Property facts; Media that are `visibility = PUBLIC`, `checksum` not null, `listing` = this Listing, reduced to id, kind, shot, descriptionAr, durationSeconds; Q&A with an answer (question and answer only); and `{ ready, missing, confirmedRecently }` from `readiness()`. It never includes the owner Person at all, the timestamp `lastConfirmedAt`, or an open question.
- **Private by default now:** Listing: bottomPrice, netPriceToSeller, negotiable, priceDropPlan, feePaperSignedAt, bumpFrequency, askingGapPercent, owner, listedAt, lastConfirmedAt (replaced by the boolean), createdBy/updatedBy and every other system field, and all D checklist fields except through `ready`. Property: name, street, titleHolder, coOwners, papersCheckedAt, papersCheckedBy, notes, latitude, longitude, monthlyRent, purpose, marketStatus, ourEstimate, ourEstimateAt, marketEstimate, sightings, listings. Sayable Property: propertyType, area name, sizeM2, rooms, floor, isTopFloor, onMainStreet, isCorner, receptionLayout, landShareM2, views, licenceStatus, papersSeen, finishing, isNewTower, lift, ownersAssociation, the three meter flags, readyToMoveIn, furnishing, immediateHandover. Sayable Listing: dealType, status (gate), askingPrice, downPaymentPercent, installmentYears. Media sayable: kind, shot, descriptionAr, durationSeconds; private: checksum, stage, widthPx, heightPx, whatsapp cache fields, property, name. The #44 privates that have no field yet (reason for selling, commission, other offices listing it) are covered by the same rule: a new field has no entry, so the spec fails until someone classifies it.
- **The test (`context.spec.ts`).** Build an input where every field of every object, taken from the manifest, holds the sentinel `SECRET::<objectName>.<fieldName>`, plus six Media rows: public and processed (kept), INTERNAL, PUBLIC but unprocessed, PUBLIC on another Listing, PUBLIC but trashed, an internal paper scan. Serialize the context. Assert: no `say: false` sentinel appears anywhere in the JSON; every `say: true` sentinel does; exactly the one Media id appears; an unanswered Q&A is absent; a property with the owner's name and phone on the Person yields no trace of either. This is the done-when 2 test.

### 6. Size and the cut

About 2,650 lines without the manifest snapshot. Three ordered PRs, each ending in the checks below:

| PR | content | lines | done-when it proves |
|---|---|---|---|
| B9a | ids, 5 objects, Listing fields and inverses, 14 index files, role touch, `vivia/` (sayable, readiness, context) with specs | ~1,300 | #2 |
| B9b | readiness runner and 3 triggers, record page tabs and views, record pages for the new objects, nav, Today section, seed, verify steps | ~800 | #1 |
| B9c | `media-process` (checksum, dedupe, thumbnail) and its triggers, role (UPLOAD_FILE, Media destroy), sharp dependency, verify steps | ~550 | #3 |
| B9d (optional) | gallery front component | ~350 | nicer #1 |

B9b and B9c both need only B9a and can run in parallel. Version bumps 0.13.15 to 0.14.0, 0.14.1, 0.14.2.

## Units

Each unit ends in a check and does not start until the one before it is green.

**U0, blocking spike (throwaway branch, ~150 lines, not merged; before B9c, and (f) before B9b).** On the dev stack, with the app role as the function runs it:
(a) a function with `sharp` in `dependencies` and the computed import returns a WebP for a PNG under the local driver;
(b) it fetches a FILES url through `TWENTY_API_URL` and hashes it;
(c) with UPLOAD_FILE, `uploadFile(...)` on the thumbnail field id works and an update attaches it;
(d) an update on a soft-deleted Media works, a duplicate checksum write throws a recognizable error, and `destroyMedia` with `canDestroyObjectRecords` removes the file (the url then 404s);
(e) `media.*` with `updatedFields: ['file']` fires on create and does not fire on a checksum write;
(f) a relation TABLE widget with `listing = current` AND `kind IS ['PHOTO']` renders, "+" creates a row with `listingId` and `kind` set, and the order follows the option order.
Check: all six recorded with log lines in the PR. Stop and re-plan if (a) fails (fallback: the sidecar above), (d) fails (the lookup-only dedupe above), (f) fails (put the tables in a front component, so B9d moves forward).

**U1 (B9a), data shape (~700).** ids; Media, Post, PostStat, ListingQa, MediaSend; Listing fields; indexes. Check: `yarn lint && yarn typecheck && yarn test` (the snapshot shows only new ids); `app.sh` installs 0.14.0; `app.sh --check` is clean; pg_indexes lists each index and both unique ones.

**U2 (B9a), sayable, readiness, context (~600 with specs).** Check: the context spec above passes; a readiness table test (each of the 14 missing keys alone; ready; exactly 29 and 30 days; rent price; floor 0 counts as set; four shots only; one INTERNAL photo; EDITED_VIDEO internal) passes; a deliberate new field without an entry fails the exhaustiveness spec (shown once in the PR, then removed).

**U3 (B9b), readiness runner (~250 with tests).** Check: a vitest with a fake api over 450 listings (past 200) writes 450 once and 0 on the second run; live: setting `licenceStatus` on a sample property flips the missing list within 30 s.

**U4 (B9b), the Listing page, views, Today (~550).** Check: `app.sh --check`; the verify steps below.

**U5 (B9c), media-process (~400 with tests).** Pure parts first: `sameBytes` decision table (no holder, self holder, live twin, trashed twin, race error), a thumbnail plan (skip over 40 MB, non-image). Check: vitest, then the live dedupe step below.

**U6 (B9c), verify and docs (~150).** `.claude/skills/verify/media.mjs`; README lines (role now has UPLOAD_FILE and destroy on Media). Check: full `verify.mjs` green.

## Hard invariants (the reviewer tests these first)

1. Every field of Listing, Property, Media and Listing Q&A has a registry entry, and `buildViviaContext` copies by allowlist. A field added without an entry fails typecheck or the manifest spec.
2. A context contains no `say: false` field, no Person data, no `lastConfirmedAt` timestamp, and no unanswered Q&A.
3. A Media reaches Vivia only if `visibility = PUBLIC`, `checksum` is not null, `listing` is this Listing and it is live. Default visibility is INTERNAL, and no function ever sets PUBLIC.
4. Functions write only D fields: `viviaReady`, `missingItems`, `checksum`, `thumbnail`, `widthPx`, `heightPx` (and later the whatsapp cache and `repliedWithin24h`). They never write what a person typed.
5. One live Media per checksum per workspace; a trashed or restored Media never blocks a re-upload; the duplicate is destroyed, its file goes with it, and a Task names the kept one. Two concurrent uploads of the same bytes end with one row.
6. Rerun writes nothing: `media-process` on a processed row returns before any download; `runReadiness` writes only changed listings; the duplicate Task id is deterministic.
7. No handler writes the object it triggers on except through a field outside its `updatedFields` list.
8. Writes go in chunks of 200 and one spec goes past 200.
9. No query leaves the workspace: functions use only `TWENTY_APP_ACCESS_TOKEN` (`app/src/jobs/api.ts:1-3`). The role gains destroy on Media only and UPLOAD_FILE, nothing else.
10. A `uid()` key never changes and nothing is renamed in one version.
11. The cron runs at worker local time (06:10, after freshness).
12. Sample data: names end in (عينة), phones +2010999900xx, fixed `a1a00000-…` ids.

## Verify steps (click-through handoff, `media.mjs`)

- `listing-page-arabic`: open the sample Listing; the tab titles are الصور, الفيديو والتصاميم, المنشورات, الأسئلة; the home tab shows "جاهز لفيفيا" and the missing chips; all text Arabic, `dir=rtl`.
- `photos-by-shot`: the seed adds 5 public sample photos (one per shot, generated PNGs). The الصور tab lists them in shot order. A new photo created with "+" in that tab has `listingId` and `kind=PHOTO` set.
- `readiness-flips`: seeded listing is not ready with the single missing item EDITED_VIDEO; add a public EDITED_VIDEO Media to it; within 30 s `viviaReady` is true and `missingItems` is empty; set the photo of one shot INTERNAL; missing shows that shot; restore.
- `stale-not-ready`: set `lastConfirmedAt` to 31 days ago: NOT_CONFIRMED appears (and the freshness job's UNCONFIRMED status is its own thing).
- `posts-and-qa`: a sample Post with a link and a sample Q&A show in their tabs; the open Q&A also shows in the Today section.
- `same-photo-twice`: upload the same PNG twice through `uploadFilesFieldFileByUniversalIdentifier` and create two Media; poll 30 s: exactly one live row with that checksum, the second row's file url answers 404, one DUPLICATE_MEDIA Task exists naming the kept row; run it twice concurrently: still one. Then trash the kept row and upload again: it is accepted.
- `thumbnail`: the kept row has a thumbnail whose WebP decodes at ≤480 px, and widthPx/heightPx match the PNG.
- `vivia-context`: `yarn test` output for the context spec in the PR; headless step posts nothing to Vivia (it does not exist), the unit test is the proof.
- `cleanup-media`: probes trashed and destroyed; gone after reload.
- Numbers for #41: the 450-listing readiness run (apiCalls, ms), and the time from upload to checksum (the worker's queue delay).

## Open questions for Mohamed (product calls only, each with my recommended answer)

1. **Street and exact location:** may Vivia say the street name and send a pin? Recommended: no until the owner approves, so `street`, `latitude`, `longitude` are private now; flipping it is one registry line.
2. **Where do photos live?** Recommended: photos Vivia may send are attached to the Listing (upload on the Listing page, or set the listing on a library photo), and the Property keeps papers, raw clips and the floor plan. A relisted flat re-points its photos. The other choice keeps every photo on the flat but needs the gallery front component (B9d) before the Listing page can show them.
3. **A duplicate upload:** recommended: it disappears and a task says which photo was kept. The other choice keeps both rows and flags the second, which breaks "one file".
4. **Send copy:** make a JPEG ≤1600 px copy with each upload now (one more field, about 20 lines), or when Vivia sends? Recommended: when Vivia sends, since the photo you upload then is already in the library.
5. **"Papers status" in readiness:** recommended: the licence status is filled in. Stricter: also that we checked the papers (`papersCheckedAt`). Also, must the edited video be public? Recommended yes.
6. **Photo grid:** are file chips with a preview click enough for the first handoff? Recommended: yes, ship B9a to B9c, then decide on the gallery after you use it.

## Principles

I did not read the leaf principle skills this session, so I cite none by name; the design choices that follow them are the ones stated in the text (one fact stored once for status, orientation and Q&A status; deterministic ids and guarded writes for reruns; a spike with a named fallback before the risky unit).
