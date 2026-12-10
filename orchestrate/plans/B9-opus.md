# B9 plan, opus runner (2026-12-09)

Goal: B9 (#45) in the `alameen` app so each Listing is the one complete record Vivia answers from: its photos by shot, edited videos, posts with links, Q&A and a readiness checklist, with private facts kept out of anything Vivia sees by code, not by prompt.

Smallest change that meets #45's three done-when lines: five app objects (Media, Post, Post stat, Listing Q&A, Media send), a typed sayable/private registry with a pure `buildViviaContext`, two derived readiness fields on Listing, one media-file logic function (checksum dedupe plus sharp thumbnail), and native record-page widgets. No core edit, no front component in the first three PRs.

Base: `/home/mohamed/Personal/alameen-b9`, develop @ e0bb60e2a9, app 0.13.15. Paths below without a prefix are under `packages/`. `app/` means `packages/twenty-apps/alameen/`.

## What I found that changes the brief

1. **A FILES file can belong to one record only, and a second record cannot point at the first file.** Linking a file that is already permanent throws "already associated with a permanent files field. Please re-upload" (`twenty-server/src/engine/twenty-orm/field-operations/files-field-sync/files-field-sync.ts:512-524`). So "merge the second upload onto the first file" is impossible. The duplicate *record* has to go.
2. **Removing a file from a FILES field does not free storage.** An update that drops a fileId only soft-deletes the `core.file` row (`files-field-sync.ts:576-580`). The blob is deleted only when the record holding it is **destroyed** (`twenty-server/src/engine/core-modules/file/files-field/listeners/files-field-deletion.listener.ts:36-113` queues `FilesFieldDeletionJob`, which calls `deleteByFileId`). Trashing keeps the blob too. So "keeps one file" means the duplicate Media is destroyed, not trashed. The app role then needs `canDestroyObjectRecords` on Media only. That reverses the role file's "never a destroy" (`app/src/roles/default.role.ts:12-13`) for one object, and the PR must say so.
3. **An upload never passes through anything we own.** The UI calls `uploadFilesFieldFile`, which writes the blob as a temporary file with no checksum (`twenty-server/src/engine/core-modules/file/files-field/resolvers/files-field.resolver.ts:27-50`, `.../files-field/services/files-field.service.ts:81-92`). `core.file` has no checksum column (`.../file/entities/file.entity.ts:19-66`). Linking it to the record flips it permanent (`files-field-sync.ts:566-575`). The first place we see the bytes is a `media.*` database event after the record is saved. Dedupe is therefore after the fact: detect, keep the first, destroy the second.
4. **sharp can run in an app logic function, but only if it is not bundled.** Functions are esbuild-bundled to one `.mjs` with a fixed external list that has no `sharp` (`twenty-sdk/src/cli/utilities/build/common/esbuild-watcher.ts:18-39,160-167`; one-shot build `build-application.ts:66-80`). sharp loads a `.node` binary, which esbuild cannot bundle. But the local driver installs the app's production `dependencies` from its `package.json` + `yarn.lock` into a deps layer (`twenty-server/src/engine/core-modules/logic-function/logic-function-drivers/drivers/local/services/local-layer-manager.service.ts:33-72`, yarn `workspaces focus --all --production` at `.../application-package/utils/copy-yarn-engine-and-build-dependencies.ts:27-29`). It symlinks that `node_modules` next to the running bundle (`.../local/services/local-child-process-runner.service.ts:13-51`). The bundle's banner defines `require = createRequire(import.meta.url)` (`twenty-shared/src/application/constants/NodeEsmCjsBanner.ts`). So `createRequire(import.meta.url)('sharp')` is opaque to esbuild and resolves at run time from the layer. sharp ≥ 0.33 ships prebuilt `@img/sharp-*` packages with no compile step, which matters because the engine sets `enableScripts: false` (`.../application-package/constants/yarn-engine/.yarnrc.yml`). The server image is Alpine (`twenty-docker/twenty/Dockerfile:87`), so yarn picks `@img/sharp-linuxmusl-x64`. Unit 1 proves it live.
5. **The Lambda driver builds the same deps layer on the server** (`.../drivers/lambda/services/lambda-layer-manager.service.ts:84-89`). On an Alpine server that layer would hold musl binaries, which do not run on Lambda's glibc. The engine `.yarnrc.yml` lists `os` and `cpu` but no `libc`. That is a SaaS-time problem with a known fix (`libc: [glibc, musl]` upstream, or the wasm build). It doesn't block B9 on desktop.
6. **Twenty never renders an image in a list.** A FILES cell is a chip with an icon and the file label (`twenty-front/src/modules/ui/field/display/components/FileChip.tsx:40-66`). So the sharp thumbnail has no consumer in native widgets. Its consumers are a front component gallery (allowed: `html-img` and `html-video` at `twenty-front-component-renderer/src/constants/AllowedHtmlElements.ts:45,168`) and Vivia's WhatsApp previews later. B9 still makes it at upload, per #45, and stores it as a second FILES field on Media.
7. **A function can upload a file itself.** `uploadFilesFieldFileByUniversalIdentifier` is on the metadata endpoint, guarded by `UPLOAD_FILE` (`files-field.resolver.ts:52-75`), and the guard accepts an application (`twenty-server/src/engine/guards/settings-permission.guard.ts:44-51`). Upstream's call-recording app does exactly this from a logic function, then links `{ fileId, label }` (`twenty-apps/internal/call-recording/src/logic-functions/end-recording.ts:199-222`). The SDK's own client wraps it (`twenty-sdk/src/cli/utilities/client/twenty-client-template.ts:200-256`).
8. **A relation table widget takes a view with filters.** A FIELD widget in TABLE mode renders the full record table over `configuration.viewId`, with the current record id in context for `isCurrentRecordSelected` filters (`twenty-front/src/modules/page-layout/widgets/field/components/FieldWidgetRelationTable.tsx:38-60`). The app already uses this for سجل الأسعار (`app/src/page-layouts/property-record-page.page-layout.ts:143-148`, `app/src/views/price-history.view.ts:25-31`). So photos, videos, posts and Q&A each get a filtered table on the Listing page, and two widgets can show the same relation (photos and videos) with different views. Whether the table honours a view's group-by (photos grouped by shot) is not proven. Unit 1 checks it, and the fallback is a sort by shot, then order, with shot as the first column.
9. **Fields can be added to the app's own Listing from separate files.** The manifest takes standalone `defineField`s for any object id (`twenty-server/src/engine/core-modules/application/application-manifest/services/compute-application-manifest-all-universal-flat-entity-maps.service.ts:140-172`), the way `app/src/fields/owned-listings-on-person.field.ts` adds to Person. B9 leaves `listing.object.ts` and `today/sections.ts` alone, which removes the B6a conflict. Only `ids.ts` gains a new block at its end.
10. **Listing has none of #44's "reason for selling", "commission" or "other offices listing it" fields.** Commission is implied by `netPriceToSeller` (`app/src/objects/listing.object.ts:140-148`) and the fee paper (`:214-224`). Other offices come from the Property's sightings. The registry classifies what exists. A field added later (reason for selling) fails the build until someone classifies it.
11. **Size.** About 2,350 lines by my count. Below, I cut it at #45's three done-when lines into three PRs, plus an optional fourth.

## Data shape

**R** = a person types it, and no function ever writes it. **D** = written only by a function and labelled computed (description says "محسوب"). Keys are API values. Labels are Arabic in code.

### Media (وسائط, app object, PR a)

| field | type | R/D | note |
|---|---|---|---|
| name | TEXT | R | label identifier, e.g. "مطبخ ١" |
| file | FILES, max 1 | R | the original |
| thumbnail | FILES, max 1 | D | WebP, 480 px long side, photos only (PR c) |
| kind | SELECT, default PHOTO | R | PHOTO · VIDEO · DESIGN · DOCUMENT · VOICE_NOTE |
| stage | SELECT, default RAW | R | RAW · EDITED · PUBLISHED |
| shot | SELECT null | R | LIVING_ROOM · BEDROOM · KITCHEN · BATH · VIEW · STREET · BUILDING · PAPERS (BEDROOM is Q4) |
| order | NUMBER INT null | R | order inside a shot |
| durationSeconds | NUMBER INT null | R | videos and voice notes |
| orientation | SELECT null | R | PORTRAIT · LANDSCAPE · SQUARE |
| visibility | SELECT, default INTERNAL | R | PUBLIC · INTERNAL. Never null |
| descriptionAr | TEXT null | R | the AI drafts it later, Mohamed approves. B9 only stores it |
| checksum | TEXT null, unique | D | sha256 hex of the original's bytes (PR c) |
| whatsappMediaId | TEXT null | D | cache written by Vivia later |
| whatsappMediaExpiresAt | DATE_TIME null | D | |
| property | M2O Property, SET_NULL | R | papers, raw clips, floor plan |
| listing | M2O Listing, SET_NULL | R | what the Listing page and Vivia read |
| sends | O2M → MediaSend.media | | |

Why kind and stage are split differently from the brief: the brief's kinds RAW_CLIP and EDITED_VIDEO repeat what `stage` says, so "RAW_CLIP, PUBLISHED" would be a legal row that means nothing. With kind = what the file is and stage = how far along it is, an edited video is `kind VIDEO, stage EDITED or PUBLISHED`, and no row contradicts itself (principle Model the Domain).

Why property and listing are both optional and nothing keeps them in sync: a photo added from the Listing page gets only `listing`, and making Mohamed also pick the property is friction for nothing. A Media's flat is `property ?? listing.property`. Readiness and Vivia read Media by `listing` only. Papers and raw clips hang on `property`.

The content-engine Short: when it exists, it adds `short` (M2O Short, SET_NULL) on Media and `media` (O2M) on Short. That is an added nullable field with no backfill, so nothing in B9 waits for it.

### Post (منشور, PR a)

| field | type | R/D | note |
|---|---|---|---|
| name | TEXT | R | label identifier |
| listing | M2O Listing, SET_NULL | R | |
| channel | SELECT | R | FB_PAGE · INSTAGRAM · TIKTOK · WHATSAPP_STATUS · FB_GROUP |
| postType | SELECT | R | REEL · PHOTO · CAROUSEL · TEXT · GROUP_POST (`type` is avoided as a field name) |
| url | LINKS | R | |
| externalPostId | TEXT null | R | unique with channel: the nightly pull's idempotency key (#42 rule 3) |
| postedAt | DATE_TIME | R | |
| caption | TEXT null | R | |
| ctaKeyword | TEXT null | R | indexed, because lead source by CTA keyword (#44 §4) looks it up |
| stats | O2M → PostStat.post | | |

Media used is deferred. Nothing in B9 or the Vivia piece reads it. "Which media get replies" goes through Media send. A PostMedia junction later is an added object with no backfill.

### Post stat (إحصائية, PR a)

post (M2O, CASCADE), capturedAt (DATE_TIME), reach, plays, watchTimeSeconds, comments, shares, dms (NUMBER INT null), source (SELECT: PAGE_API · MANUAL). Append-only: rows are added, never edited by a function. PAGE_API rows are D (the later pull). MANUAL rows are R (group posts typed by hand, #44 §2). Unique index (post, capturedAt), so the pull can't add one snapshot twice.

### Listing Q&A (سؤال وجواب, object `listingQuestion`, PR a)

listing (M2O, CASCADE), question (TEXT, label identifier), answer (TEXT null), askedAt (DATE_TIME, default now), askedBy (M2O Person null). No `status` or `answeredAt`. "Answered" is "answer is not empty", so a stored status would be a second fact to keep in sync with it. The OPEN view filters `answer is empty`, and the time of the answer is in the record's timeline. The answer's description says Vivia will say it word for word, which is #44's "approved answer".

### Media send (إرسال, object `mediaSend`, PR a)

media (M2O, CASCADE), person (M2O Person, SET_NULL), channel (SELECT: WHATSAPP · MESSENGER · INSTAGRAM_DM), sentAt (DATE_TIME), externalMessageId (TEXT null, unique: the webhook key), repliedWithin24h (BOOLEAN null, D: written by the inbox piece from messages). B9 creates the object and shows it on the Media page only. Nothing writes rows yet.

### Listing additions (standalone `defineField` files, PR a and b)

| field | type | R/D | PR | note |
|---|---|---|---|---|
| media | O2M → Media.listing | | a | |
| posts | O2M → Post.listing | | a | |
| questions | O2M → ListingQuestion.listing | | a | |
| viviaReady | BOOLEAN, default false | D | b | "جاهز لفيفيا (محسوب)". False until computed, so an uncomputed listing is never promoted |
| viviaMissing | MULTI_SELECT null | D | b | the checklist, keys below. Written in the same update as viviaReady |

Property gets `media` (O2M). Person gets `mediaSends` and `questionsAsked` (O2M), as fields on Twenty's Person like `owned-listings-on-person.field.ts`.

### Indexes (≤ 10 per object, `indexOn`)

media.listing, media.property, media.checksum (unique; field and index ship in a, nothing writes the field until c); post.listing, post (channel, externalPostId) unique, post.ctaKeyword; postStat (post, capturedAt) unique; listingQuestion.listing; mediaSend.media, mediaSend.person, mediaSend.externalMessageId unique; listing.viviaReady (PR b). Each workspace has its own schema, so every unique index is per workspace by construction (#43 point 4).

## Q1. Thumbnail with sharp

- **Yes on the local driver, by the route in finding 4.** `sharp` goes in `dependencies` (not dev) in `app/package.json`. The handler loads it with `createRequire(import.meta.url)('sharp')` in one small module (`src/media/sharp.ts`), so the import is opaque to esbuild and runs from the deps layer. Calls are `sharp.concurrency(1)`, `sharp.cache(false)`, then `.rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 })`, with `limitInputPixels` left at its default.
- **Memory.** Every database event chunk runs up to 20 payloads at once, each in its own child process (B6-opus, `logic-function-trigger.job.ts:26-38`). Twenty photos dropped at once could mean 20 node processes with libvips. Unit 1 measures the worker container's peak RSS (`docker stats`) for 20 photos. If it is over 1.5 GB, thumbnails move out of the event into the same function's `*/5` cron, which runs one photo at a time and caps 50 per run. The checksum stays on the event.
- **Lambda (later):** works if the layer is built for glibc (finding 5). That gets one line in the PR and an issue, not a fix now.
- **Fallback if sharp won't load at all:** a pure-JS encoder (`jpeg-js` decode + a box resize + JPEG encode) bundles normally. It is about 5× slower and has no WebP, which is fine at our volume. Thumbnails stay on the server. Client-side canvas thumbnails would only cover uploads through our own component, and a server-core change is ruled out.
- **Where it lives:** a second FILES field `thumbnail` on the same Media. The function uploads it against that field's universal id (finding 7), then sets `thumbnail: [{ fileId, label: '<name>-thumb.webp' }]`. The server checks that the file was uploaded for that field (`files-field-sync.ts` `validateFileFieldUniversalIdentifier`).
- Videos get no thumbnail. That needs ffmpeg, which is out of scope. The gallery shows a video icon instead.

## Q2. Same photo twice keeps one file

Mechanism: one logic function `media-file` with `databaseEventTriggerSettings: { eventName: 'media.*', updatedFields: ['file'] }` and a nightly cron (both triggers on one function, B6-opus finding). Creates, deletes, restores and destroys pass the filter, and updates pass only when `file` changed (B6-opus, `transform-event-batch-to-event-payloads.ts:56-61`). The function's own writes (checksum, thumbnail) don't retrigger it.

`handleMedia(id)`:
1. Read the Media with deleted ones included: `id file checksum thumbnail kind deletedAt`. Gone, trashed, or no file: if a checksum or thumbnail is still set, clear them (D). Then stop.
2. Stream the original from `file[0].url` (signed, `${SERVER_URL}/file/...?token=`, `file-url.service.ts:33-59`) through `crypto.createHash('sha256')`, so a 200 MB video never sits in memory.
3. If the hash equals `checksum` and the thumbnail is present (or the media is not a photo), stop. A rerun writes nothing.
4. Look for another Media with this checksum, trashed ones included (`readAll` with the deleted filter, `app/src/jobs/api.ts:32,73-79`).
   - **None:** update `{ checksum }`. Then, for a photo, upload the thumbnail and update `{ thumbnail }`. If the checksum write fails on the unique index, a concurrent twin won the race, so go to step 4 again once.
   - **Found (the original):** this Media is the duplicate. If the original is trashed, restore it. Then destroy this Media, which deletes its blob through Twenty's own destroy path (finding 2). The original's R fields are never touched.
5. Log `{ id, outcome: 'kept' | 'duplicate' | 'unchanged', bytes, ms }`.

What Mohamed sees: he adds a photo that is already on file; a few seconds later the new row is gone after a reload, and the existing one is there, back from the trash if he had trashed it. That is honest but quiet. The optional PR d gallery checks the hash in the browser before upload (`crypto.subtle.digest`) and says "الصورة دي موجودة في <bdi>…</bdi>" instead. The function stays as the guarantee.

Is the unique index enough? It is the race guard, not the whole mechanism. Twenty's unique indexes ignore `deletedAt` (B6-opus finding 3), and here that is what we want: a trashed original keeps its checksum, so re-uploading it restores it instead of storing the bytes again. NULLs never collide, so Media still being hashed don't block each other.

The nightly cron reruns `handleMedia` for every Media that has a file and no checksum, or a photo with no thumbnail (200 per page). That is the backfill and the repair for a missed event (#42 rule 1).

## Q3. Readiness

Stored D fields, not read-time only, because three readers need it: a filterable view (جاهزية فيفيا), the Vivia piece (server side, no UI), and the Listing page. The rule is one pure function, `readiness(listing, property, media, now) → { ready, missing }`, in `src/vivia/readiness.ts`. The functions call it to write the fields, and `buildViviaContext` calls it to report readiness and freshness.

Where each item lives today:

| item | key | source |
|---|---|---|
| area | AREA | Property.area (M2O, `property.object.ts:109`) |
| price | PRICE | Listing.askingPrice (`listing.object.ts:125`) |
| size | SIZE | Property.sizeM2 |
| rooms | ROOMS | Property.rooms |
| floor | FLOOR | Property.floor, 0 = ground (`property.object.ts:152`) |
| finishing | FINISHING | Property.finishing |
| papers status | PAPERS | Property.licenceStatus not null (Q2 asks whether papersCheckedAt is the stronger rule) |
| a property at all | PROPERTY | Listing.property; without it every Property item is missing too |
| ≥ 5 public photos | FIVE_PHOTOS | Media: listing = this, kind PHOTO, visibility PUBLIC, file set, not trashed |
| living room, kitchen, bath, view, building | SHOT_LIVING_ROOM … SHOT_BUILDING | the same photos, one per shot |
| ≥ 1 edited video | EDITED_VIDEO | Media: kind VIDEO, stage EDITED or PUBLISHED, PUBLIC, file set |
| confirmed within 30 days | CONFIRMED | Listing.lastConfirmedAt ≥ now − 30 days (the freshness job's `staleBefore`, `app/src/jobs/freshness.ts`) |

Recompute (`src/jobs/readiness-run.ts`, `runReadiness(listingIds | 'all')`): read the listings, their properties by id, and their Media by `listing in [...]`, 200 per page. Compute. Write only the rows whose `{ ready, missing }` changed, through `updateByValue` (`app/src/jobs/api.ts:96-116`), so listings with equal results share one update of ≤ 200 ids. Triggers, each a thin file:
- `listing.*`, updatedFields `property, askingPrice, lastConfirmedAt` → that listing. This one also carries the cron `0 4 * * *` → `'all'`, which is what flips CONFIRMED when 30 days pass with no event. It runs in worker local time, after the freshness job.
- `property.*`, updatedFields `area, sizeM2, rooms, floor, finishing, licenceStatus` → that property's listings.
- `media.*`, updatedFields `listing, kind, stage, shot, visibility, file` → `before.listingId` and `after.listingId`, so moving a photo between listings fixes both.

The writes touch only viviaReady and viviaMissing, which are in no trigger's updatedFields, so there is no loop. Status (SOLD, WITHDRAWN) is not a readiness item. Vivia checks status on its own, and the context carries it.

## Q4. Record page (Listing), Arabic, RTL

`listing-record-page.page-layout.ts` gains one tab, فيفيا (position 150, VERTICAL_LIST), and the fields view moves viviaReady and viviaMissing right after status.

| # | widget | type | view / config |
|---|---|---|---|
| 1 | جاهزية فيفيا | FIELD, mode FIELD | `viviaReady` |
| 2 | الناقص | FIELD, mode FIELD | `viviaMissing`: the checklist as Arabic chips (ناقص صورة المطبخ, ناقص فيديو متعدل, …). An empty list reads "جاهز" through the field's empty-state label |
| 3 | الصور | FIELD, mode TABLE on `listing.media` | view `صور العرض`: listing = current, kind = PHOTO; grouped by shot in option order if U1 shows groups work, else sorted shot then order; columns shot, name, file, visibility, order, descriptionAr |
| 4 | الفيديوهات | FIELD, mode TABLE on `listing.media` | view `فيديوهات العرض`: kind = VIDEO, stage in EDITED, PUBLISHED; columns name, file, visibility, durationSeconds, orientation |
| 5 | البوستات | FIELD, mode TABLE on `listing.posts` | view: postedAt desc; columns name, channel, postType, url, postedAt, ctaKeyword |
| 6 | الأسئلة | FIELD, mode TABLE on `listing.questions` | view: askedAt desc; columns question, answer, askedAt, askedBy |

`record-page.ts` grows a `relationTable(key, name, fieldId, viewId, title, row)` helper whose widget id comes from `name`, not the field id, because widgets 3 and 4 share `listing.media`. Also: a Media record page (fields, property and listing cards, sends table), a Post page (fields, listing card, stats table newest first), and a Listings view جاهزية فيفيا (AVAILABLE, columns name, viviaReady, viviaMissing, lastConfirmedAt). Twenty mirrors the layout under the Arabic locale, which B10 already set for the workspace. User names appear only in Twenty's own relation chips. The PR d gallery wraps names in `<bdi>`.

No اليوم section in B9. `sections.ts` is shared with B6a, and the جاهزية فيفيا view covers it. A section is one entry later.

## Q5. The Vivia privacy boundary

- **Classification:** `src/vivia/sayable.ts` holds `LISTING_SAYABILITY` and `PROPERTY_SAYABILITY`, typed `Record<keyof typeof LISTING.field | keyof typeof LISTING_EXTRA, Sayability>` with `as const satisfies`. Adding a key to `ids.ts` without classifying it is a type error. B6a's `matches` hits this on merge, which is the point. `Sayability` is `'SAYABLE' | 'PRIVATE' | { relation: readonly string[] }`, where the last one lists the target fields that may be said (area → `['name']`, never `medianPricePerM2`).
- **Exhaustiveness test** (`src/vivia/__tests__/sayable.spec.ts`): it reads the built manifest the way `manifest.spec.ts` does. Every field whose `objectUniversalIdentifier` is Listing or Property, from both `objects[].fields` and standalone `fields`, must have an entry by universal id. This catches a field declared without an `ids.ts` key, which the type can't see.
- **Private, per #44 and the fields that exist:**
  - Listing: owner (name and phone), bottomPrice, netPriceToSeller (it reveals the commission), feePaperSignedAt, priceDropPlan, askingGapPercent, bumpFrequency, createdBy, updatedBy.
  - Property: street, latitude, longitude, titleHolder, coOwners, papersCheckedBy, notes, ourEstimate, ourEstimateAt, marketEstimate, marketStatus, sightings (other offices), listings.
  - Sayable: the flat's facts (type, area name, size, rooms, layout, floor, top floor, views, licence status, papers seen, finishing, lift, meters, ready to move in, furnishing, handover, purpose), plus askingPrice, dealType, status, negotiable, downPaymentPercent, installmentYears, lastConfirmedAt and listedAt.
  - The builder lists every field in the PR as a table, for Mohamed to check line by line.
- **Two layers, both in code:**
  1. `viviaSelection(registry)` builds the GraphQL field list from SAYABLE entries only, so private columns never leave Postgres. The later Vivia reader uses only this.
  2. `buildViviaContext({ listing, property, media, questions }, now)` is pure. It copies only SAYABLE keys (the input may hold anything). It keeps only Media with `visibility = PUBLIC`, a file, not trashed, and neither kind DOCUMENT nor shot PAPERS (#44: paper scans are never sent, even if mis-marked PUBLIC). It keeps Q&A with a non-empty answer, and adds `readiness()` and `fresh`.
- **The test** (`src/vivia/__tests__/context.spec.ts`): build a listing and property where every field holds a sentinel `«PRIVATE:<name>»` or `«SAY:<name>»`, plus Media in every visibility × kind × shot × trashed combination with sentinel ids and an owner Person with a sentinel phone. Assert that `JSON.stringify(context)`:
  - holds no `«PRIVATE:` string;
  - holds no INTERNAL, DOCUMENT, PAPERS or trashed media id;
  - **holds every** `«SAY:` sentinel and every PUBLIC photo id, so an empty context can't pass.
  - A second case asserts `viviaSelection` names no PRIVATE field.

## Q6. Size and the cut

| PR | contents | lines (no snapshot, no yarn.lock) | done-when |
|---|---|---|---|
| **B9a** | ids; 5 objects; Listing/Property/Person inverse fields; 11 indexes; sayable registry + selection + `buildViviaContext` + both tests; views and Listing tab widgets 3-6; Media and Post pages; seed sample; verify steps | ≈ 1,250 | #45 line 2; line 1 except the checklist |
| **B9b** | viviaReady, viviaMissing; `readiness()` + table test; `readiness-run` + 3 triggers + cron; widgets 1-2; جاهزية فيفيا view; listing.viviaReady index | ≈ 520 | #45 line 1 complete |
| **B9c** | sharp dependency; `media-file` function (checksum, dedupe, thumbnail, nightly backfill); `api.ts` gains `uploadFile`, `destroyOne`, `restoreOne`; role: UPLOAD_FILE flag, destroy and soft-delete on Media | ≈ 450 | #45 line 3 |
| B9d (optional) | front component gallery: thumbnails by shot, ✓/✗ checklist from `readiness()`, pre-upload duplicate check | ≈ 450 | experience, not done-when |

The order puts the riskiest mechanism (sharp, destroy) last as a PR but first as a spike (U1), so a failure there reshapes only B9c.

## Units

Each unit ends in a check, and no unit starts until the one before it is green (principle Sequence Work into Verifiable Units).

**U1, blocking spike (throwaway branch, ~150 lines, not merged).** On the dev stack, run by the builder; this plan starts nothing.
- (a) A Media object with `file` and a `media.*` / `updatedFields: ['file']` function that logs the payload, reads `file[0].url`, fetches it, and logs sha256 and size. Create a Media in the UI, then upload a file into it. Expect two runs: create with no file, then the update with the hash.
- (b) The same function loads sharp through `createRequire`, makes a WebP, uploads it with `uploadFilesFieldFileByUniversalIdentifier` and links it. The thumbnail chip shows on reload.
- (c) Destroy a Media with the app token. `core.file` has no row for that fileId afterwards, and the storage path is gone.
- (d) Drop 20 photos at once and record the worker's peak RSS.
- (e) A FIELD TABLE widget over a view with `mainGroupByFieldMetadataUniversalIdentifier = shot` shows groups. A VERTICAL_LIST tab holds two TABLE widgets on the same relation.

Check: each result in the PR with logs and query output. **Stop if:**
- (a) fails: a `*/5` cron over Media `updatedAt` > last run, with the same handler.
- (b) fails on load: the pure-JS fallback (Q1).
- (c) leaves the blob: B9c ships dedupe that destroys the record, and the leftover blob is noted as a core gap in an issue. No core edit.
- (d) is over 1.5 GB: thumbnails move to the cron.
- (e) has no groups: sort by shot.

**U2, B9a data shape (~600).** ids block; five object files; inverse fields; indexes; views; pages. Check: `yarn lint && yarn typecheck && yarn test` (snapshot shows only new ids); `app.sh` installs 0.14.0; `app.sh --check` clean; `pg_indexes` lists all 11.

**U3, B9a privacy boundary (~330 with tests).** `sayable.ts`, `context.ts`, both specs. Check: the tests pass. Then mark one Listing field SAYABLE in a scratch edit, see the sentinel test fail, and revert. Delete one registry entry and see typecheck fail, then revert. Both failures are pasted in the PR.

**U4, B9a sample and verify (~320).**
- seed.mjs: one sample listing (عينة) on the sample property with 6 PUBLIC photos and 1 INTERNAL paper scan, 1 post with a link, 2 Q&As (one open). Images are tiny PNGs generated in seed.mjs with zlib, each a different colour so every hash differs, uploaded with `uploadFilesFieldFileByUniversalIdentifier`.
- verify `listing-media.mjs`, then README and `features/listing-media.md`.

Check: full `verify.mjs` green.

**U5, B9b readiness (~520).** `readiness.ts` + table test (each item missing alone; exactly 5 photos with one shot missing → not ready; INTERNAL photos don't count; trashed don't; raw video doesn't; 29 vs 31 days); `readiness-run.ts` + test with a fake api over 450 listings asserting every write has ≤ 200 ids and a second run writes 0; triggers; widgets; view. Check: tests, then live: the sample listing shows ناقص فيديو متعدل; add a PUBLIC edited video → ready after reload; set the video INTERNAL → back to missing; move lastConfirmedAt to 31 days ago and run the cron with `executeOneLogicFunction` → CONFIRMED missing. Report apiCalls and ms for the cron over 500 listings (#41).

**U6, B9c media file (~450).** Pure `mediaFileStep(record, hash, twin) → 'unchanged' | 'keep' | 'duplicate' | 'restore-and-duplicate' | 'clear'` with a table test; the handler; api additions; role. Check, live:
- the same PNG into two Media: one row left; `core.file` and storage hold one blob for that hash (psql + `ls`);
- trash the original, upload again: the original is restored, one blob;
- the same payload run twice through `executeOneLogicFunction`: the second writes nothing;
- two uploads of one photo within a second: one survivor;
- a photo has a WebP thumbnail under 40 KB;
- a 50 MB video is hashed with worker RSS below the U1 number.

## Hard invariants (reviewer checks these first)

1. `buildViviaContext` output never contains a PRIVATE field, an INTERNAL Media, a DOCUMENT, a PAPERS shot, a trashed Media or an unanswered question. Tested by sentinels, including the positive half.
2. Every Listing and Property field is classified. The type fails on a missing `ids.ts` key, and the manifest test fails on any field without an entry.
3. Media visibility defaults to INTERNAL and is never null. No function writes visibility, kind, stage, shot, listing, property, name, file or any R field anywhere.
4. One blob per (workspace, sha256): the checksum unique index is the race guard; a duplicate Media is destroyed, never trashed; an original's R fields are never written; a trashed original is restored, not duplicated.
5. No function writes a field in its own trigger's updatedFields: media-file writes checksum and thumbnail (filter `file`); readiness writes viviaReady and viviaMissing (filters exclude both).
6. viviaReady is true exactly when viviaMissing is empty; both are written in one update; viviaReady defaults false.
7. Every function is idempotent: a rerun with no change in between writes nothing (asserted with a call counter in unit tests and with `updatedAt` unchanged live).
8. Writes in chunks of ≤ 200, tested over 450 rows.
9. Every query uses `TWENTY_APP_ACCESS_TOKEN` only (`app/src/jobs/api.ts:1-3`); no cross-workspace read.
10. `listing.object.ts`, `property.object.ts` and `today/sections.ts` are unchanged; new Listing and Property fields live in `src/fields/`.
11. App role: UPLOAD_FILE added; destroy and soft delete granted on Media only, nowhere else.
12. Sample data ends in (عينة), phones +2010999900xx, fixed `a1a00000-…` ids, no real people or real photos.

## Verify steps for the click-through handoff (`listing-media.mjs`, headless)

- `listing-vivia-tab`: open the sample listing → tab فيفيا → الصور shows 6 photos grouped (or sorted) by shot in Arabic; the paper scan is absent from الصور; الفيديوهات empty; البوستات shows one post whose link opens; الأسئلة shows two, one with an empty answer.
- `listing-checklist` (B9b): الناقص shows "فيديو متعدل" → attach a PUBLIC edited video in the UI → reload within 30 s → جاهز لفيفيا checked, الناقص empty → set the video INTERNAL → reload → back.
- `vivia-context-boundary`: the U3 test run printed as the step's evidence, plus a live read through `viviaSelection` on the sample listing, asserting no private field name in the response keys.
- `media-dedupe` (B9c): upload the seed's kitchen PNG into a new Media on the sample listing → poll 30 s → the new row is gone, the original remains, one `core.file` row with that path prefix; trash the original, upload again → restored.
- `media-thumbnail` (B9c): a new photo gets a thumbnail chip after reload; the WebP is < 40 KB.
- `cleanup-media`: probes destroyed, the sample untouched.

## Line estimate

≈ 2,220 across B9a-c (1,250 + 520 + 450), plus ≈ 150 spike and ≈ 450 for optional B9d. Measured against this app's existing files, e.g. `listing.object.ts` is 227 lines for 17 fields; Media is 18 fields.

## Questions for Mohamed (product calls, each with my recommendation)

1. **The same photo on a second listing of the same flat** (sold, then rented): recommended, the existing photo moves to the new listing; you change its عرض field, nothing is uploaded again. The other choice, a photo shared by many listings, needs a junction object and makes "which listing is this photo on" a list.
2. **"Papers status" for readiness:** recommended, licence status is filled in (what buyers ask first). The stricter choice is that someone checked the papers (papersCheckedAt set), which blocks Vivia on more listings until the papers are seen.
3. **Is "negotiable" sayable?** Recommended yes: Vivia says "السعر فيه فصال" only when the field says so, and never the bottom price. If you'd rather Vivia never hint at room on price, it goes private.
4. **Shots:** recommended to add BEDROOM (أوضة نوم) to #44's list. It isn't required for readiness, but bedroom photos are what buyers ask for after the kitchen.

## Principles applied

- **Model the Domain:** I split kind and stage, so no row can be a published raw clip. Q&A has no status field (answered = an answer exists). The checklist is a typed multi-select, not prose.
- **Boundary Discipline:** the privacy boundary is code at the edge. `viviaSelection` keeps private columns in Postgres. `buildViviaContext` is pure and is the only builder. Prompts never enforce it.
- **Make Operations Idempotent:** the checksum is compared before any write. The unique index settles races. Readiness writes only changed rows. Both functions have a nightly reconcile.
- **Subtract Before You Add:** PostMedia and the اليوم section are deferred. No status on Q&A. Listing and Property inverses go in standalone field files instead of the shared object files.
- **Sequence Work into Verifiable Units:** U1 is a blocking spike with a named fallback for each failure. Each unit ends in a command or a live check. Each PR closes one done-when line.
