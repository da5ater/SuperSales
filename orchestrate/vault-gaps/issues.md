

######## #48 [OPEN] B10 · Make it ours: defaults, menu, Today home
Part of #1. Decision: https://github.com/da5ater/alameen/issues/47. **Runs right after B2 (#32), before B5.** It creates the `alameen` Twenty app skeleton (#43) that B5, B6, B8 and B9 then add to.

**What:**
- `twenty-apps/alameen` app skeleton, installed in the local workspace.
- Opportunities deactivated.
- Companies relabelled **مكاتب / Offices**: B2B fields hidden; type (office, developer), area, phone, Facebook page and `blocked` added.
- The menu in this order: اليوم · العقارات · العروض · الطلبات · الناس · المكاتب · المعاينات · الصفقات · المهام. Items for objects that don't exist yet appear as B5, B6 and B8 land.
- **Today** page, empty sections are fine until the objects exist: calls due, new leads, viewings today, listings missing items for Vivia, new matches.
- Workflows and dashboards hidden from the menu.

**Done when:** a fresh workspace with the app installed shows no Opportunities, shows Offices with only our fields, has the menu in the order above, and opens on Today. Core diff: none.




######## #47 [CLOSED] Make Twenty ours: hide Opportunities, Companies → Offices, Today home
Mohamed, 2026-12-07, after B2 got Twenty running: "it's not customized for our own specific needs… it has companies, people, opportunities… it needs to be just like I own it."

## Resolution (Mohamed's answers)
- **Opportunities: hidden.** It is deactivated, and our **Deal** (B8) and buyer **stages** (B6) replace it.
- **Companies becomes Offices (مكاتب).** The standard object is relabelled and covers other brokerage offices and developers. It holds the broker list, its agents (People with a broker role) and the sightings it posts. Fields: type (office, developer), area, phone, Facebook page, `blocked` (broker list = no reply, #22 ruling), number of listings seen. Twenty's B2B fields we don't use (employees, ARR, ICP, LinkedIn…) are hidden.
- **People stays People (الناس)**, with our roles and fields (B6).
- **Tasks and Notes stay** (call tasks, freshness tasks). Workflows and dashboards are hidden from the menu for now.
- **Build order:** right after B2 comes **B10 "Make it ours"**, then B5, B6, B8 and B9, and only then B3 (Arabic polish) and B4 (Tauri shell).
- **Home is "Today" (اليوم):**
  - calls due: owners to reconfirm (30-day freshness);
  - new leads from Vivia;
  - viewings today;
  - listings missing items for Vivia (#44 checklist);
  - new sightings matched to an open wish.

## The menu (Arabic, in this order)
اليوم · العقارات · العروض · الطلبات · الناس · المكاتب · المعاينات · الصفقات · المهام

## How (per #43)
Everything goes through the `alameen` Twenty app: deactivate and relabel the standard objects, hide fields, set the navigation (`defineNavigationMenuItem`), the default views (`defineView`), the record pages (`definePageLayout`) and the Today page. No edits to Twenty core.

--- comment:
Resolved by Mohamed's answers (see body). Built in B10.


######## #45 [OPEN] B9 · Listing media, posts and Vivia card
Part of #1 (build order: listings). Model: the [complete listing record decision](https://github.com/da5ater/alameen/issues/44). Blocked by #35 (B5).

**What:** in the `alameen` Twenty app (#43):
- objects **Media**, **Post**, **Post stat**, **Listing Q&A** and **Media send**, with Arabic labels;
- on Listing: **sayable / private** marking per field, and a **ready for Vivia** formula with a missing-items checklist on the record page;
- Media: sharp thumbnail at upload, a checksum unique per workspace, `visibility` defaulting to internal.

Not in this ticket: Vivia actually sending media, and the nightly Page API stats pull. Those come with inbox + Vivia (build step 2) and the scheduler (step 3). This ticket only makes the record ready for them.

**Done when:**
- In Arabic, a Listing shows its photos (by shot), edited videos, posts with links, Q&A, and a readiness checklist.
- A test proves a context built for Vivia contains no private field and no internal media.
- Uploading the same photo twice keeps one file.




######## #44 [CLOSED] Complete listing record: media, posts, Vivia card, touches
Mohamed, 2026-12-06: "Every entry should have all of the information it needs, so it can be sent in Vivia. I add the edited videos, the posts I made about it, all the information… so Vivia and the AI can do analytics."

## Resolution: the listing is the one complete home for everything about a flat
Vivia answers and sends only from the record, and the AI analyses only what the record holds. So everything about a flat lives on the record, linked: facts, media, posts and every touch.

### 1. Media (وسائط): one object for every file
- **Links:** to a **Property** (photos, raw clips, floor plan, paper scans) and optionally to a **Listing** or a content-engine **Short** (edited reel, carousel, Canva design, price card).
- **Fields:**
  - `file` (Twenty FILES field);
  - `kind`: photo, raw clip, edited video, design, document, voice note;
  - `stage`: raw, edited, published;
  - `shot`: living room, kitchen, bath, view, street, building, papers;
  - `order`, duration, orientation;
  - a thumbnail (sharp, per #43);
  - checksum, so the same file is never stored twice (#42).
- **`visibility`:**
  - **public** means Vivia may send it;
  - **internal** means it is never sent (paper scans, the owner's face or number, anything with an address the owner didn't approve);
  - the default is internal until Mohamed marks it public.
- **`description_ar`:** what is in the file, in Arabic. The AI drafts it from the frame and Mohamed approves it. This lets Vivia pick "send the kitchen photo" and lets the AI search the media.
- **`whatsapp_media_id` + expiry:** a cache, so the same file isn't re-uploaded to the Cloud API on every send.

### 2. Post (منشور): every time we published about the listing
- **Links:** to the Listing, plus the Short and the Media used.
- **Fields:**
  - channel: our Facebook page, Instagram, TikTok, WhatsApp status, or a Facebook group (pasted by hand, the link logged afterwards);
  - type: reel, photo, carousel, text, group post;
  - link and external post id;
  - posted at;
  - caption text and CTA keyword.
- **Post stats (إحصائية)** are append-only snapshots (reach, plays, watch time, comments, shares, DMs), pulled nightly from the Page API. They are derived data, per #42. Group posts get only what we can see, typed in or read by the read-only helper.

### 3. The Vivia card on the Listing: what Vivia may say
- Every Listing field is either **sayable** or **private**. Private fields are the bottom price, the owner's name and phone, the reason for selling, the commission, and the other offices listing it. Vivia's context is built only from sayable fields and public Media. This is enforced in code, not in the prompt.
- **Listing Q&A (سؤال وجواب):** questions buyers asked plus Mohamed's approved answers. When Vivia gets a question it can't answer from the record, it says it will check, and the question lands as a to-do for Mohamed. His answer is saved on the listing for next time. The record grows from real questions.
- **Readiness:** a Listing is **ready for Vivia** when it has area, price, size, rooms, floor, finishing, papers status, at least 5 public photos (living room, kitchen, bath, view, building), at least 1 edited video, and was confirmed within 30 days. A listing that isn't ready shows its missing items as a checklist. Vivia doesn't promote a listing that isn't ready or isn't fresh, and for an unconfirmed one it says "let me confirm it's still available".

### 4. Every touch is logged, so the AI can do analytics
- **Media send (إرسال):** media, person, channel, time, and whether they replied within 24 h.
- **Source on every lead and conversation:** the post (via CTA keyword or comment), the ad id, the group, or a referral.
- These links answer, per listing, per post and per structure: which posts bring DMs, which media get replies, and which listings get viewings and deals. That is what the Feedback engine and the double-down read.

### What is not stored
- Other offices' photos: only their sighting (#38) and the link.
- AI-made images or video of the flat: never (standing rule).

--- comment:
Resolved: see body. Build in B9.


######## #43 [CLOSED] Stack idioms: Twenty app SDK, Postgres, BullMQ, Tauri, media
Mohamed, 2026-12-06: "if there is something idiomatic to the stack for optimization, add it." Companion to #41 (performance) and #42 (data rules). These were checked against our Twenty v2.9.0 source, not from memory.

## Resolution: use the stack's own way first

### Twenty (biggest lever)
1. **Build our domain as a Twenty app, not by editing core.** `packages/twenty-sdk` and `twenty-apps/examples/hello-world` provide:
   - `defineObject`, `defineField`, `defineIndex`, `defineView`, `definePageLayout`, `defineRole`, `defineLogicFunction` and `defineAgent`;
   - logic-function triggers: `cronTriggerSettings`, `databaseEventTriggerSettings` and `httpRouteTriggerSettings`.
   
   Property, Sighting, Listing, Area, Wish, Viewing, Deal and Call go in an `alameen` app (`twenty-apps/alameen`). The core diff stays near zero, so upstream merges stay cheap (#41 point 4), and the app is installable per workspace for SaaS later. Drop into core only for something the SDK can't do, and say why in the PR.
2. **Indexes through `defineIndex`** on every relation and filter field from #41 point 6, so Twenty's metadata knows about them and migrations stay in sync.
3. **Jobs:**
   - The 30-day freshness job is a cron logic function that does one bulk update by filter, not a loop.
   - Wish auto-match runs on a database-event trigger (sighting or wish created or updated), only for that record.
   - A heavy set-based query that the API can't express efficiently moves to a core job through Twenty's MessageQueue, with a measured reason.
4. **Tenancy is Twenty's workspace.** Twenty already gives each workspace its own Postgres schema (`getWorkspaceSchemaName`). **This replaces #42 point 7:** no `tenant_id` column on Twenty objects. Our own non-Twenty tables (the render queue, the outbox) carry `workspace_id`.
5. **Trim by config** (#41 point 4): `MESSAGING_PROVIDER_GMAIL_ENABLED`, `MESSAGING_PROVIDER_MICROSOFT_ENABLED`, `CALENDAR_PROVIDER_GOOGLE_ENABLED`, `CALENDAR_PROVIDER_MICROSOFT_ENABLED`, `IS_IMAP_SMTP_CALDAV_ENABLED`, `IS_BILLING_ENABLED` and `IS_MULTIWORKSPACE_ENABLED` all off on desktop.
6. **Reads use Twenty's GraphQL with its dataloaders.** Ask only for the fields a view needs, and use cursor pagination (`first`/`after`). Never one request per row.

### Postgres
7. **`pg_stat_statements` on.** Any PR that adds a query on a hot path pastes its `EXPLAIN (ANALYZE, BUFFERS)`.
8. **Partial indexes for the common filter**, for example active listings only, or sightings in the last 30 days.
9. **Desktop tuning is small and explicit:** `shared_buffers` about 128–256 MB and autovacuum left on. The values live in the shell config, not on someone's machine.

### Redis and BullMQ
10. **`maxmemory-policy noeviction`.** BullMQ requires it, and Twenty's compose files already set it, so the desktop shell keeps it. Use a small `maxmemory`, because retention is already capped (Twenty's `QUEUE_RETENTION` sets `removeOnComplete`/`removeOnFail`).
11. **Idempotency the BullMQ way:** a deterministic `jobId` (external message id, post id + hash) dedupes in the queue, on top of the database unique key from #42.
12. **BullMQ's built-in limiter** for Meta and WhatsApp calls, instead of our own sleeps.

### Node (server and worker)
13. Run the server and the worker as **two processes with a capped heap** (`--max-old-space-size`). On desktop, keep the worker's concurrency low and allow one heavy job at a time.

### Tauri shell (B4)
14. Release profile: `lto = true`, `codegen-units = 1`, `strip = true`, `opt-level = "s"`. The system webview only.
15. Postgres, Redis and Twenty run as **sidecars** that the shell starts, health-checks and stops cleanly on quit. The render, WhisperX and browser tools start only on demand (#41 point 5).

### Front end and media
16. **Arabic fonts are subset `woff2`**, only the families in the brand kit, and preloaded.
17. **Images go through `sharp`** at upload: one thumbnail plus one web size in WebP. The UI never loads originals in lists.

### Render and AI workers
18. **HyperFrames** reuses one headless Chrome per batch of reels, never one per reel.
19. **WhisperX** uses the faster-whisper CTranslate2 backend with `int8` on CPU. The model loads once per batch, and the process exits afterwards.

Applies to B4 (shell), B5, B6 and B8 (built as the `alameen` Twenty app), and B2 (config trims, pg_stat_statements).

--- comment:
Resolved: see body. Point 4 corrects #42 point 7 (tenancy = Twenty workspace schema).


######## #42 [CLOSED] Data design rules (DDIA): record vs derived, idempotency, constraints
Mohamed, 2026-12-06: "if any other DDIA concepts can be added, add them." Companion to #41 (performance). Only the ideas from *Designing Data-Intensive Applications* that pay off at our size: one Postgres, desktop first, multi-tenant later. Sharding, multi-leader replication and stream processors stay out until a measured need.

## Resolution: data design rules

1. **Source of truth vs derived data.**
   - Sightings, calls, messages, viewings and deals are the record. They are append-only: we add new rows instead of editing history.
   - A property's current price and status, its freshness, wish matches, broker scores, stats, search and embeddings are all derived. Each one can be rebuilt from the record by a job. When a derived value looks wrong, fix the job and rebuild; never hand-edit it.
2. **Event time vs processing time.** A sighting stores both when the post appeared in the group (`seenAt`) and when we logged it (`recordedAt`). The 30-day freshness rule uses `seenAt`. All times are UTC `timestamptz`, and jobs read "now" from Postgres, not from the app's clock.
3. **Idempotent everything.**
   - Delivery is at least once. Every BullMQ job, Meta webhook and WhatsApp webhook carries an idempotency key, and duplicates are dropped by a unique constraint on that key (for example the external message id, or the source post id plus a content hash for sightings).
   - Running a job twice does no harm.
4. **No dual writes (outbox).** A change that must also trigger a job writes an outbox row in the same transaction. A relay then enqueues the job, so the database and the queue never disagree.
5. **Let the database enforce the rules.**
   - Use unique and check constraints and foreign keys instead of checks in app code. Examples: one active listing per property per lister, one deal per property sale, no double-booked viewing slot (exclusion constraint).
   - Closing a deal and splitting the commission run in one transaction, with row locks (`SELECT … FOR UPDATE`), to avoid write skew.
6. **Schema evolution without breakage.**
   - Migrations follow expand, then migrate, then contract: add the new field, backfill, switch readers, and drop the old field only in a later release. This is because desktop installs and the later SaaS will run mixed versions.
   - Job payloads and webhook payloads carry a `version` field.
7. **Tenancy = Twenty workspace** (corrected, see https://github.com/da5ater/alameen/issues/43): Twenty already gives each workspace its own Postgres schema, so Twenty objects get no `tenant_id` column. Our own non-Twenty tables (outbox, render queue) carry `workspace_id`, first in their indexes. Row-level security only if those tables need it.
8. **Reliability = backups you have restored.**
   - Desktop: a nightly `pg_dump` plus the media folder, copied to a second place, and one test restore per release. The verify skill checks it.
   - SaaS later: a managed Postgres with point-in-time recovery.
9. **One leader, no sync.** The desktop app runs its own single Postgres. When SaaS comes, we migrate the data one time. We never build two-way desktop↔cloud sync (multi-leader conflicts), unless a ticket proves the need.
10. **Batch for analytics.** Feedback-engine stats, broker scores and the monthly double-down are nightly batch recomputes from the record. Only DMs and webhooks run in real time.

Applies to B5, B6 and B8 (constraints, the append-only record, derived fields, idempotent ingestion), B2 (backup and restore in the verify skill), and the later inbox, comment bot and feedback engine.


--- comment:
Resolved: see body. Standing rule alongside #41.


######## #41 [CLOSED] Performance stance: measure, budget, trim
Mohamed, 2026-12-06: "be memory, speed and efficiency cautious, with an optimizing attitude in every step."

## Resolution
Performance is a standing rule on every build ticket, not a later clean-up phase. **Measure first, then keep a budget.**

1. **Baseline (B2).** Once Twenty runs locally, record: idle RAM of the whole stack (Postgres, Redis, server, worker), cold start time, and p95 load time of a list view and a record page. After B7 lands, measure again on the seed data.
2. **Budget per PR.** Each PR states the before and after numbers for what it touches. A regression over 10% needs a reason in the PR, or a fix.
3. **Starting targets** (to confirm against the B2 baseline): idle stack under 2 GB RAM, record page p95 under 300 ms on seed data, cold start under 60 s.
4. **Trim Twenty.** Switch off Twenty features we don't use (calendar and email sync, unused integrations) by env or flag, so the server and worker load less. Do it by config, not by forking code, so upstream merges stay cheap.
5. **Heavy tools run on demand.** HyperFrames (Chrome), WhisperX and the browser helper run as one-shot jobs that start when needed and exit afterwards. They never stay resident.
6. **Database.**
   - Index every relation and filter field: sighting → property, sighting date, listing status, area, and the wish match fields.
   - The 30-day freshness job and wish auto-match run as set-based SQL in batches, never row by row.
   - No N+1 queries; lists use cursor pagination.
7. **Media.** Make thumbnails once at upload. Originals stay in file storage, not in Postgres.
8. **No new services without a measured need.** One Postgres and one Redis, as already decided. pgvector is switched on only when a feature uses it, with an HNSW index.
9. **The Tauri shell uses the system webview.** Never bundle Chromium.

Applies to: B2 (baseline), B5/B6/B8 (indexes, batch jobs), B4 (shell), and the render and AI workers later.

--- comment:
Resolved: see body. Standing rule on every build ticket; B2 records the baseline.


######## #39 [OPEN] B8 · Viewings, deals and commission
Part of #1. Model: [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38).

**What:** **Viewing** (معاينة): date, buyer, Property, who went (Mohamed, Dad, brother), outcome, viewing fee paid, optional evidence. **Deal** (صفقة): Property, buyer, seller, price asked vs sold, months to sell, commission % and amount from each side, collected (yes, partial, no), how the buyer and the property were found, partner broker + split. No introduction log (rejected 2026-11-05). Deals roll price per m² up into Area.

**Done when:** a Deal shows expected vs collected commission per side, and a dashboard sums uncollected commission.
--- comment:
Performance rule (https://github.com/da5ater/alameen/issues/41): index every relation and filter field; freshness and auto-match run as batch SQL; cursor pagination; the PR states before and after numbers.
--- comment:
Data rules (https://github.com/da5ater/alameen/issues/42): keep the record append-only and rebuild derived fields by job; use constraints rather than app checks; ingestion is idempotent (source post id + hash); sightings store both seenAt and recordedAt; tenant_id goes first in indexes.
--- comment:
Stack idiom (https://github.com/da5ater/alameen/issues/43): build these objects in a Twenty app (`twenty-apps/alameen`, using twenty-sdk `defineObject`/`defineField`/`defineIndex`), not by editing core. Freshness is a cron logic function; auto-match runs on a database-event trigger. No `tenant_id` column, because the Twenty workspace schema already is the tenant (#42 has been corrected).


######## #38 [CLOSED] Real estate data model for Desouk
## Question

Twenty's default CRM model fits a tidy market. How must it be customized for Desouk's informal, ever-changing resale market (one flat posted by many offices at different prices, prices moving, owners vanishing, buyers going around the broker)?
--- comment:
**Resolution (Mohamed, 2026-12-06):**

- **Property + sightings:** a Property is the real flat entered once; every appearance is a Sighting with source, poster, date and price; our Listing is our own offer on it.
- **Freshness:** reconfirm every 30 days; unconfirmed → nudge → escalate → remove; only confirmed listings are posted.
- **Visibility:** all fields visible to every user (revisit when staff join).
- **Wishes + auto-match:** buyers' wishes are stored and matched against new listings and sightings.

## The Desouk real estate model (glossary)

The market is informal and keeps changing: one flat is posted in many groups by the owner and several offices at different prices, prices move, owners vanish, buyers go around the broker. The model is built for that, not for a tidy portal.

**Property** (عقار): the real thing, entered once. Type: apartment (in a tower), house, land (building / agricultural, priced per qirat), shop, building, factory. Area (link), street, main street, corner. Size m², rooms, reception layout, floor + "not the top floor", share of land m², view (Nile direct, open). **Papers:** licence status (licensed, داخل الرخصة, خالصة التصالح, رخصة إزالة, none, inside حيز عمراني for land), whose name it is in, heirs or co-owners who must agree. **Finishing** (8 levels): على الطوب, نص تشطيب, تلت تربع, لوكس, سوبر لوكس, ألترا لوكس, ع المفتاح, أول ساكن / غير مجروحة. **Building:** new tower, lift works, owners' association, meters (electricity, water, gas). **The four proofs** as quick flags: inside the licence, all meters, lift works, ready to move in (top posts with all four got 89–109 comments). Also: furniture or appliances included, currently rented (+ rent), immediate handover, for living or investment, photos and video.

**Sighting** (ظهور): each time a Property is seen: source (owner, other office, Facebook group + post link, sign, our deal, referral), who posted (person, may be a broker), date, price at that moment, price unit (total, per m², per qirat), notes. Sightings feed the price history and the pricing database, and show "listed by 4 offices, price 3M → 5M".

**Listing** (عرض): our own offer on a Property: owner (person), asking price, bottom price, price-drop schedule (optional variable), installments (down payment %, years), negotiable, status (available, reserved, sold, withdrawn, **unconfirmed**), **last confirmed** date, months on market, other offices also listing it, how often the owner bumps it. Every price change is kept with its date.

**Freshness:** a Listing not confirmed for **30 days** turns *unconfirmed*; Vivia or Dad gets a nudge to call the owner; no answer → escalate → remove. Only confirmed listings go into posts and ads.

**Area** (منطقة): Desouk places (الشركات, الاستاد, شارع الجيش / النيل, دحروج, مساكن بنك الإسكان, طريق السلخانة…), ring (Desouk city → villages → Kafr El Sheikh governorate), price per m² from sightings and deals.

**Person roles:** seller / owner, buyer, outside broker, asks a lot. Buyer: budget band, cash or installments, move-in timing (under 3 months = hot), in Desouk or abroad (abroad = video viewing, power of attorney), seriousness, source warmth, source (ad, post, group, referral, sign, Dad), stage. Seller: price wanted, date they need the money. **Broker detection:** phone seen across posts and groups, groups seen, posts seen, likelihood (3+ = high, 2 = medium, 1 = low, often an owner); brokers go on the broker list, get no reply, and are blocked.

**Stage:** started → qualified → call → viewing → deal, or lost (a silent timer marks a lead lost).

**Wish** (طلب): what a buyer wants: types, areas, budget band, cash or installments, move-in date. When a new Listing or Sighting matches, the buyer pops up. Wishes are also demand data for Desouk.

**Viewing** (معاينة): date, buyer, Property, who went (Mohamed, Dad, brother), outcome, viewing fee paid (variable), evidence attachment (optional). No introduction log: Mohamed rejected it on 2026-11-05.

**Deal** (صفقة): Property, buyer, seller, price asked vs sold, months to sell, commission % and amount **from each side**, collected (yes, partial, no), how the buyer was found, how the property was found, partner broker + split (referral 20–30%, joint 50/50).

**Call:** channel (call, WhatsApp call, DM, face to face), outcome (won, lost, follow-up), emotion, script, offer and funnel version (experiments), recording link.

**Visibility:** all fields visible to every user (Mohamed's ruling 2026-12-06; revisit when staff join).

Sources: vault `06 System/AI support agent.md`, `Lead history.md`, `Property map.md`, `Facebook market radar.md`, `01 Worksheets/Sales Script v1.0.md`, `Script inputs.md`, `04 Variables/`, `Research/2026-11-06 Desouq property group.md`, `Research/2026-11-27 Desouq brokers list.md`, `Deals.base`, `Calls.base`.



######## #37 [OPEN] B7 · Desouq sample data
Part of #1 (ruling #8: each module tested on sample Desouq data). Model: [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38).

**What:** a seed command with made-up names and +2010999900xx phones (never real people from the research): ~40 Properties across the Desouk areas and types; ~70 Sightings including the messy cases (one flat posted in 3 groups by 2 offices at different prices; a price climbing 3M → 3.5M → 4.5M → 5M; a "for a fast sale" drop); ~25 Listings incl. some last confirmed over 30 days ago; ~30 people across every stage incl. 4 brokers whose phones repeat across posts; ~10 Wishes, some matching seeded listings; a few Viewings and Deals with partial or unpaid commission.

**Done when:** the seed runs twice without duplicates, the freshness job flags the stale listings, auto-match fires for the matching wishes, and the verify skill loads it.

--- comment:
Research session: rewritten to follow [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38), decided with Mohamed today. Viewings and deals moved to B8 (#39).


######## #36 [OPEN] B6 · People, wishes and stages
Part of #1 (build order: leads). **Model: [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38)** (rewritten by the research session 2026-12-06). Vault: `06 System/Data model.md`.

**What:** on People: role (seller/owner, buyer, outside broker, asks a lot); buyer fields (budget band, cash or installments, move-in timing with under-3-months = hot, local or abroad, seriousness, source warmth, source); seller fields (price wanted, money-needed date); stage (started → qualified → call → viewing → deal, or lost; a silent timer marks lost). **Broker detection:** phones seen, groups seen, posts seen, likelihood (3+ high, 2 medium, 1 low); brokers on the broker list, blocked from Vivia replies. **Wish** object (طلب): types, areas, budget band, cash or installments, move-in date; **auto-match**: a new Listing or Sighting that fits a Wish notifies with the buyer. **Call** object: channel, outcome, emotion, script / offer / funnel version, recording link. Relations: owner ↔ Listings, poster ↔ Sightings, buyer ↔ Wishes. Timeline from Twenty.

**Done when:** a buyer with a Wish pops up when a matching Listing is created; a phone seen in 3 group posts is flagged as a likely broker; a Leads view by stage exists in Arabic.

--- comment:
Research session: rewritten to follow [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38), decided with Mohamed today. Viewings and deals moved to B8 (#39).
--- comment:
Performance rule (https://github.com/da5ater/alameen/issues/41): index every relation and filter field; freshness and auto-match run as batch SQL; cursor pagination; the PR states before and after numbers.
--- comment:
Data rules (https://github.com/da5ater/alameen/issues/42): keep the record append-only and rebuild derived fields by job; use constraints rather than app checks; ingestion is idempotent (source post id + hash); sightings store both seenAt and recordedAt; tenant_id goes first in indexes.
--- comment:
Stack idiom (https://github.com/da5ater/alameen/issues/43): build these objects in a Twenty app (`twenty-apps/alameen`, using twenty-sdk `defineObject`/`defineField`/`defineIndex`), not by editing core. Freshness is a cron logic function; auto-match runs on a database-event trigger. No `tenant_id` column, because the Twenty workspace schema already is the tenant (#42 has been corrected).
--- comment:
From https://github.com/da5ater/alameen/issues/47: a broker Person links to their **Office**; `blocked` lives on the Office, and a Person is blocked when their Office is. Opportunities is gone; stages live on the Person / Wish.


######## #35 [OPEN] B5 · Properties, sightings and listings
Part of #1 (build order: listings). **Model: [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38)** (rewritten by the research session 2026-12-06; the old single-Listing plan is replaced). Vault: `06 System/Data model.md`.

**What:** four custom objects with Arabic labels, created in every new workspace (in the `alameen` Twenty app, #43; tenancy = the workspace):
- **Property** (عقار): the real flat entered once. Type, area (link), street, main street, corner, size, rooms, reception layout, floor + not-top-floor, share of land, view; papers (licence status incl. داخل الرخصة / خالصة التصالح / رخصة إزالة / حيز عمراني, whose name, heirs or co-owners); finishing (8 levels: على الطوب … أول ساكن); building (new tower, lift, owners' association, meters); the four proofs as flags; furniture, rented + rent, handover, living or investment. Media, posts and the Vivia card are in B9 (#45).
- **Sighting** (ظهور): Property, source (owner, other office, group + post link, sign, our deal, referral), poster (person), date, price, price unit (total, per m², per qirat).
- **Listing** (عرض): our offer on a Property: owner, asking and bottom price, price-drop schedule (optional), installments (down %, years), negotiable, status (available, reserved, sold, withdrawn, unconfirmed), last confirmed, months on market, other offices listing it, bump frequency; price changes kept with dates.
- **Area** (منطقة): name, ring (Desouk city, villages, governorate), price per m² rolled up from sightings and deals.
- **Freshness job:** a Listing not confirmed for 30 days turns unconfirmed and creates a call task for the owner; escalate, then withdrawn.

**Done when:** in Arabic, a Property can carry several Sightings at different prices with a visible price history; a Listing goes unconfirmed after 30 days in a test with a moved clock; lists filter by area, price, finishing and the four proofs.


--- comment:
Research session: rewritten to follow [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38), decided with Mohamed today. Viewings and deals moved to B8 (#39).
--- comment:
Performance rule (https://github.com/da5ater/alameen/issues/41): index every relation and filter field; freshness and auto-match run as batch SQL; cursor pagination; the PR states before and after numbers.
--- comment:
Data rules (https://github.com/da5ater/alameen/issues/42): keep the record append-only and rebuild derived fields by job; use constraints rather than app checks; ingestion is idempotent (source post id + hash); sightings store both seenAt and recordedAt; tenant_id goes first in indexes.
--- comment:
Stack idiom (https://github.com/da5ater/alameen/issues/43): build these objects in a Twenty app (`twenty-apps/alameen`, using twenty-sdk `defineObject`/`defineField`/`defineIndex`), not by editing core. Freshness is a cron logic function; auto-match runs on a database-event trigger. No `tenant_id` column, because the Twenty workspace schema already is the tenant (#42 has been corrected).
--- comment:
Autopilot: building (plan: Twenty app `packages/twenty-apps/alameen`, pre-installed; this PR covers the app and the four objects with Arabic labels and verify steps; the Area price job and the freshness job follow in a second PR).
--- comment:
From https://github.com/da5ater/alameen/issues/47: a Sighting's poster links to an **Office** (the relabelled Companies) when it's another office. Build inside the app skeleton from B10 (#48).
--- comment:
Ready for handoff on branch `b5-listings-app` at 677160e. Verify 14/14 twice; the licence rule (داخل الرخصة does not count) has its own step, shown to fail when broken; all review fixes rechecked by a fresh verifier. PR opens after the handoff is accepted.


######## #34 [OPEN] B4 · Tauri desktop shell
Part of #1 (map rulings #4 Hosting: desktop first, #6 Tauri).

**What:** a Tauri app in `packages/alameen-desktop` that starts the local backend (Postgres, Redis, server) and opens the front in its window; closing the app stops what it started.

**Done when:** the app builds on Linux, opens the Arabic workspace, and the PR reports measured RAM for the whole stack with the shell versus the browser (the vault estimate was 7–8 GB, never measured).
--- comment:
From https://github.com/da5ater/alameen/issues/43: the Tauri release profile uses lto, codegen-units=1, strip and opt-level s. Postgres, Redis (with noeviction and a small maxmemory) and the Twenty server/worker run as sidecars that the shell starts, health-checks and stops on quit, with a capped Node heap. Heavy tools start only on demand.
--- comment:
Order change (Mohamed, https://github.com/da5ater/alameen/issues/47): this ticket now comes **after** B10, B5, B6, B8 and B9. The Desouk model comes first.


######## #33 [OPEN] B3 · Twenty in Arabic, right to left
Part of #1 (first build step: run Twenty in Arabic and confirm RTL; upstream RTL PR #25854).

**What:** Arabic as the workspace default; screenshot every main page (sign in, People, Companies, Opportunities, a record page, settings, a table with filters, command menu) headless in Arabic; fix every layout that breaks right to left.

**Done when:** a screenshot set before/after sits on the PR, no page has mirrored-wrong layout, user-entered names render with <bdi>.
--- comment:
Order change (Mohamed, https://github.com/da5ater/alameen/issues/47): this ticket now comes **after** B10, B5, B6, B8 and B9. The Desouk model comes first.


######## #32 [CLOSED] B2 · Run Twenty locally + verify skill
Part of #1. Blocked by B1.

**What:** one command brings up Postgres + Redis (docker compose) and Twenty's server and front in dev mode on configurable ports, with a seeded workspace; plus a project verify skill (`.claude/skills/verify/`) that drives the app headless (Playwright) the way a user does: sign in, open People, create a record.

**Done when:** the verify skill passes on develop and prints the measured RAM of the running stack.
--- comment:
Autopilot: building
--- comment:
Added by the research session: per https://github.com/da5ater/alameen/issues/41, B2 also records the **baseline**: idle RAM of the whole stack, cold start time, and p95 of a list view and a record page. Put the numbers in the PR and in the verify skill so later PRs can compare.
--- comment:
Also from https://github.com/da5ater/alameen/issues/42: the verify skill should include a backup and test-restore check (pg_dump + media folder).
--- comment:
From https://github.com/da5ater/alameen/issues/43: on desktop, turn off the unused Twenty providers by env (Gmail, Microsoft, Google calendar, IMAP/CalDAV, billing, multiworkspace), and enable pg_stat_statements before measuring the baseline.
--- comment:
Built on `b2-local-run-verify` at 825e183: `alameen/dev/up.sh|down.sh|status.sh|baseline.sh|backup.sh` and the verify skill (6-step headless journey). Reviewer and live verifier found 10 bugs, all fixed; a second fresh verifier passed 7/7. Baseline: cold start 22–29 s, idle RAM 1.57 GB, People list p95 3.1–3.6 s, record p95 2.4–2.6 s. Research-session scope (#41–#43) included. Handoff ready, waiting for Mohamed's OK; no PR yet.
--- comment:
Merged in #46 at its CI-green head 0e2b301 (second verifier 7/7 at 825e183; the later commit only trims comments and passed a full verify run).


######## #31 [CLOSED] B1 · Import Twenty into this repo
Part of #1 (build order step 1, map rulings #7 Trunk and #9 Code home).

**What:** bring Twenty's code and full git history into this repo, keep an `upstream` remote to twentyhq/twenty, and make `develop` the working branch.

- Merge Twenty's `main` (latest tagged release) into our history with `--allow-unrelated-histories`; keep our README and `docs/agents`.
- Replace Twenty's GitHub workflows with one lean CI for this repo (install, lint and typecheck of the projects we touch), so a private repo doesn't burn Actions minutes on Twenty's full matrix.
- Document how to pull upstream updates in `docs/upstream.md`.

**Done when:** develop holds Twenty with history, CI is green, `git log` shows Twenty's commits.
--- comment:
Autopilot: building
--- comment:
Merged in #40 (merge commit, Twenty v2.9.0 history kept). CI green, reviewer clean, fresh verifier passed 5/5 at 7e5a881. Server typecheck locally: 2:45, peak 4.34 GB RSS.


######## #30 [OPEN] Content engine measures on Facebook
## Question

Which numbers does each content engine workflow read and judge on, now that Facebook Reels ranking and originality rules is answered? Map each workflow's measure (hold rate, watch time, retention, follows per 1,000 views, comments → DMs → serious chats) to what the Page API actually returns, and set the targets (green, yellow, red) the Feedback engine uses.



######## #29 [OPEN] Full ads requirements list
## Question

Gather every ad and marketing requirement from the system notes (Ad matrix, Swan loop, Feedback engine, Social scheduler, AI support agent, Content engine) into one list, then decide which open-source bases cover the most.



######## #28 [OPEN] Sam's lessons 5-12 and 5-13
## Question

HITL: Mohamed watches Consulting Accelerator lessons 5-12 and 5-13 and saves them to the vault, so the full ads requirements can be listed.



######## #27 [OPEN] AI model bake-off
## Question

Run 50 real Egyptian buyer messages through the candidate models (API, local) and score answers on Vivia's chat rules. The result sets the default model in the AI provider layer before the inbox module.



######## #26 [OPEN] Arabic render test
## Question

Render our Arabic fonts and a mixed price string ("1.5M ج.م · 120 m²") in a Canva Autofill template and in a HyperFrames reel frame. Record whether letters join and words order correctly. AFK where the agent can; Canva login is Mohamed's.



######## #25 [CLOSED] Reel stats from a shared link
## Question

When Mohamed taps Share on a Facebook or Instagram reel, can the system get its views and the creator's followers through an official route (oEmbed, Instagram Business Discovery, Graph API) within Meta's terms, or must it fall back to the read-only browser use? Workflow 1 step 3 of the content engine depends on it.
--- comment:
**Resolved.**
- Instagram: yes. Business Discovery returns `followers_count` plus per-reel `view_count`, `like_count`, `comments_count`, but only for Business/Creator accounts, looked up by username (match the reel by permalink). Needs our own IG Business account + App Review. (verified in Meta docs)
- Facebook: no official route for a competitor reel's views. oEmbed returns embed HTML only (author fields removed Nov 2025, token not needed since Jun 2026). Video insights need a Page token with ANALYZE on that Page. PPCA needs App Review + business verification and does not promise video views.
- yt-dlp-style fetching breaks Meta's Automated Data Collection Terms (express written permission needed) and the Facebook Terms.
- Share button: Instagram reel -> Business Discovery; Facebook reel (or personal/age-gated IG) -> Mohamed types views/followers, or the read-only browser helper fills them from his own session and he confirms. Never fetch Meta pages from our server.

Note: `1- resource/projects/current projects/عقارات الأمين/Research/2026-12-06 Reel stats from a shared link.md`



######## #24 [CLOSED] Facebook Reels ranking and originality rules
## Question

Which signals rank Facebook Reels, what does Meta count as unoriginal content (the 2025 crackdown), and which numbers do Page insights expose per reel (3-second views, retention, shares, follows)? The content engine's measures depend on it.
--- comment:
**Resolved.**

- Ranking (Meta Transparency Center, Jun 2026): mostly watch signals. How long people watch, completion, skips, full-screen taps, likes, shares to WhatsApp/Messenger, hide / see less. "Whether the reel is original content" is a named input. (verified)
- Original (Mar 2026 guidelines) = filmed or produced by the Page itself. Re-uploads, small edits (borders, speed, captions), stitched clips and plain reactions are unoriginal and get deprioritized. Repeat offenders can become non-recommendable and lose monetization. (verified)
- Our voice-over reels on our own footage are original. Borrowing hooks and structures is not named as a problem. Using other creators' footage is.
- Cross-posting: no rule against posting our own reel on IG/TikTok, but Meta says avoid visible third-party watermarks. Upload a clean master file, never a TikTok download. (verified)
- Per-reel API (v27): reach, plays, replays, total and average watch time, retention curve, follows, reactions, comments plus shares. The app also shows 3-second and 1-minute views, follower vs non-follower reach and a distribution score. 3-second views by API for reels are not confirmed.

Note: `1- resource/projects/current projects/عقارات الأمين/Research/2026-12-06 Facebook Reels ranking and originality.md`



######## #23 [CLOSED] Content engine voice, platform and tools
## Question

Whose voice, which platform, which design and video tools?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Mohamed's own voice** (captions timed by WhisperX). **Facebook first**, cross-posted to Instagram and TikTok. **All design in Canva** (Autofill API for the system, the editor for Mohamed). **Video rendered by HyperFrames** (Higgsfield only generates video). Research: `Research/2026-12-06 Canva vs open source design.md`, `Research/2026-12-06 Open-source AI video editing.md`.


######## #22 [CLOSED] Content engine shape
## Question

How is Ava Yuergens' Personal Brand Launch method turned into features?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **A module with four workflows** (a month of reels, reels → leads, monthly double-down, page setup). Each step's slow part becomes a feature; Mohamed stays only at taste and authenticity points (picking winners, keep or swap, voice-note value, script approval, filming, voice-over, render check, weekly approval). Note: `06 System/Content engine.md`.


######## #21 [CLOSED] Compound campaign timing
## Question

Run the urgent Desouq compound campaign now?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Waits for the software.** 'Software first' and 'developers are out' both stand.


######## #20 [CLOSED] Group data collection
## Question

How does the system get data from Facebook groups?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Browser use, read-only, slow, 5 to 10 top Desouk groups, once a day,** from Mohamed's Chrome. Never posts, comments or messages. Risk accepted (Meta Terms 3.2).


######## #19 [CLOSED] Inbound handling and qualification
## Question

Who gets answered, and how is a person qualified?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Answer everyone fast** (within 5 minutes), qualify after in the chat. Signals: broker, seriousness, budget band, source warmth. **Brokers go on a broker list, get no reply, and are blocked.**


######## #18 [CLOSED] Facebook outreach
## Question

How does Facebook cold outreach work?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **A queue with a one-click handoff:** the AI drafts, one click copies it and opens the chat, Mohamed sends. No automated sending. Quota: group askers ~20 a day (public reply + one DM), cold commenters ~5 a day. Research: `Research/2026-12-06 Cold reach in our niche.md`.


######## #17 [CLOSED] WhatsApp reach
## Question

How do we reach people on WhatsApp without bans?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Official Cloud API only, built the wSmartSender way:** click-to-WhatsApp ads, wa.me links and QR codes, a consent log, templates only to people who said yes, a quality and limits panel. One new verified number; Dad's number stays in the Business app. Research: `Research/2026-12-06 REA - wSmartSender and legit WhatsApp reach.md`.


######## #16 [CLOSED] Swan loop autonomy
## Question

May the AI act alone in the Swan loop?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Earned, with a fixed line.** Money-protecting actions are automatic from day one (hard stop, overspend pause, no-delivery alerts). Spend-more or delete always need a click (launch, breed, raise budget, retargeting, delete). Middle steps earn auto after ~20 calls with no override.


######## #15 [CLOSED] AI and creative in human-in-the-loop mode
## Question

How much does the AI make for ads and posts before Mohamed checks?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Two modes, human-in-the-loop first**, autonomous later from what it learns. Mohamed writes the copy from templates he finds (Egyptian real estate first, then Gulf Arabic); the AI judges (Sam + Ogilvy) with **per-rule Auto-fix diffs**; preferences are learned both as rules Mohamed accepts and silently. The swipe file stays manual.


######## #14 [CLOSED] Competitor reverse engineering timing
## Question

When do we reverse engineer competitor software?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Full logged-in reverse engineering after the product is built.** Build from the research first. wSmartSender is on that list.


######## #13 [CLOSED] Licences
## Question

AGPL bases vs selling the system later?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Decide when selling starts.** Pick the best base now; check licences before selling to other brokers. The risk sits in the CRM (Twenty is AGPL).


######## #12 [CLOSED] Ad matrix size
## Question

How big is the ad test matrix?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Sam's shape: 5 angles × 4 creatives × 30 audiences, in waves of 6**, kept after seeing the 2026 counter-case. Signs to check on judgment day are in the Ad matrix note.


######## #11 [CLOSED] Automation, dashboards, map and vectors
## Question

What runs automation, dashboards, maps and vector search?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** Automation: **Twenty workflows** + missing Activepieces features ported in. Dashboards: **Twenty's**, Metabase dropped. Map: **MapLibre GL + OpenStreetMap + Pannellum**. Vectors: **pgvector**. Speech-to-text: roadmap.


######## #10 [CLOSED] AI provider layer
## Question

Which AI models and providers?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **One plug-in provider layer:** the user plugs in an API key, a local model, or a subscription where officially allowed. A bake-off on 50 Egyptian buyer messages sets the default before the inbox module.


######## #9 [CLOSED] Code home
## Question

Where does the code live?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **This private repo, da5ater/alameen.** Twenty's history gets imported with an `upstream` remote when the core build starts.


######## #8 [CLOSED] Build order
## Question

In what order are the modules built?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** Core (Tauri + Twenty in Arabic, listings, leads) → inbox + Vivia → scheduler and content engine → ads engine → map, radar, call assistant, feedback. **The whole software first, then the business.**


######## #7 [CLOSED] Trunk codebase
## Question

Which codebase is the trunk?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Twenty.** ChatbotX's inbox and Postiz's posting are ported in as NestJS modules; Postiz's Temporal is replaced by BullMQ.


######## #6 [CLOSED] App shape and desktop shell
## Question

Separate apps side by side, or one app?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Tauri, one merged modular app** (modular monolith): the projects merged onto one Postgres, one Redis and one worker layer, changed for us.


######## #5 [CLOSED] Self-host rule
## Question

How do we use open-source projects?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** Open-source bases are **self-hosted copies we build on with agents, never paid services.** Paid-tier features are rebuilt in our own code; enterprise-folder code is never copied or unlocked.


######## #4 [CLOSED] Hosting
## Question

Desktop app or hosted SaaS?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Desktop app first**, used in Dad's business with a feedback loop, **then a multi-tenant SaaS website**. Built for both from day one: a tenant id on every record, the same web UI local and online.


######## #3 [CLOSED] Inbox and comment bot base
## Question

Which open-source base runs the inbox and the comment bot?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **ChatbotX core.** Comment automation, keyword rules, hide comments and button flows are in the free MIT core; the paid folder is team seats, multi-workspace, branding, billing. Chatwoot only if staff ever need inbox seats.


######## #2 [CLOSED] CRM base
## Question

Which open-source CRM is the base?

Vault: `current projects/عقارات الأمين/06 System/System decisions.md`
--- comment:
**Resolution:** **Twenty.** TypeScript, Arabic right-to-left merged upstream (PR #25854), Listing as its own object. Backup Krayin (MIT, RTL works). Frappe dropped (RTL broken, frappe/crm#1618). First build step: run Twenty locally in Arabic.


######## #1 [OPEN] Al-Amin system: way to the build
## Destination

Every decision needed to build the Al-Amin system is made, so the build runs module by module without stopping to decide. The core build (this repo, Twenty in Arabic, Tauri) can start now; the open tickets clear the ads engine and the content engine.

## Notes

- Domain: software for عقارات الأمين, a brokerage in Desouq, Egypt (Facebook-run, Arabic). Notes and research live in the Obsidian vault, `current projects/عقارات الأمين/` (`06 System/`, `Research/`, `_assistant/Alameen log.md`).
- Grilling tickets: call the grilling and domain-modeling skills. Research tickets: the research skill, findings as a vault note in `Research/` linked from the ticket.
- Standing preferences: plain short English; refer to tickets by name; Mohamed is in the loop only where taste and authenticity live; open-source bases are self-hosted copies we build on.
- Charted 2026-12-06 from the earlier wayfinder sessions (recorded in the vault before this tracker existed).

## Decisions so far

- [CRM base](https://github.com/da5ater/alameen/issues/2): Twenty
- [Inbox and comment bot base](https://github.com/da5ater/alameen/issues/3): ChatbotX core
- [Hosting](https://github.com/da5ater/alameen/issues/4): Desktop app first
- [Self-host rule](https://github.com/da5ater/alameen/issues/5): self-hosted copies we build on with agents, never paid services
- [App shape and desktop shell](https://github.com/da5ater/alameen/issues/6): Tauri, one merged modular app
- [Trunk codebase](https://github.com/da5ater/alameen/issues/7): Twenty
- [Build order](https://github.com/da5ater/alameen/issues/8): The whole software first, then the business
- [Code home](https://github.com/da5ater/alameen/issues/9): This private repo, da5ater/alameen
- [AI provider layer](https://github.com/da5ater/alameen/issues/10): One plug-in provider layer
- [Automation, dashboards, map and vectors](https://github.com/da5ater/alameen/issues/11): Twenty workflows
- [Ad matrix size](https://github.com/da5ater/alameen/issues/12): Sam's shape: 5 angles × 4 creatives × 30 audiences, in waves of 6
- [Licences](https://github.com/da5ater/alameen/issues/13): Decide when selling starts
- [Competitor reverse engineering timing](https://github.com/da5ater/alameen/issues/14): Full logged-in reverse engineering after the product is built
- [AI and creative in human-in-the-loop mode](https://github.com/da5ater/alameen/issues/15): Two modes, human-in-the-loop first
- [Swan loop autonomy](https://github.com/da5ater/alameen/issues/16): Earned, with a fixed line
- [WhatsApp reach](https://github.com/da5ater/alameen/issues/17): Official Cloud API only, built the wSmartSender way
- [Facebook outreach](https://github.com/da5ater/alameen/issues/18): A queue with a one-click handoff
- [Inbound handling and qualification](https://github.com/da5ater/alameen/issues/19): Answer everyone fast
- [Group data collection](https://github.com/da5ater/alameen/issues/20): Browser use, read-only, slow, 5 to 10 top Desouk groups, once a day,
- [Compound campaign timing](https://github.com/da5ater/alameen/issues/21): Waits for the software
- [Content engine shape](https://github.com/da5ater/alameen/issues/22): A module with four workflows
- [Content engine voice, platform and tools](https://github.com/da5ater/alameen/issues/23): Mohamed's own voice
- [Reel stats from a shared link](https://github.com/da5ater/alameen/issues/25): Instagram yes via Business Discovery (views, followers); Facebook has no official route, so Mohamed types the numbers or the read-only browser helper fills them for him to confirm
- [Facebook Reels ranking and originality rules](https://github.com/da5ater/alameen/issues/24): ranking is mostly watch time, finishes and shares; our own-footage voice-over reels count as original; upload a clean master to each platform (no watermarks); the API gives reach, plays, watch time, retention, follows per reel
- [Real estate data model for Desouk](https://github.com/da5ater/alameen/issues/38): Property entered once + Sightings (every post, office and price) + our Listing; reconfirm every 30 days; buyers' Wishes auto-matched; all fields visible to every user
- [Performance stance](https://github.com/da5ater/alameen/issues/41): measure first (B2 baseline), each PR states before/after, >10% regression needs a reason; heavy tools on demand, indexes + batch SQL, trim Twenty by config
- [Data design rules (DDIA)](https://github.com/da5ater/alameen/issues/42): sightings/calls/deals are the append-only record, everything else derived and rebuildable; seenAt vs recordedAt; idempotency keys + outbox; DB constraints over app checks; expand/contract migrations; tenancy = Twenty workspace schema; tested backups; one leader, no desktop↔cloud sync
- [Stack idioms](https://github.com/da5ater/alameen/issues/43): our domain is a Twenty app (twenty-sdk defineObject/defineIndex/logic functions with cron and DB-event triggers), core diff near zero; config trims; pg_stat_statements + EXPLAIN in PRs; BullMQ jobId dedupe + limiter; Tauri sidecars + lean release profile; sharp thumbnails, subset Arabic woff2; one Chrome per render batch, WhisperX int8
- [Complete listing record](https://github.com/da5ater/alameen/issues/44): every flat holds its Media (public/internal, shot, Arabic description), Posts + stats, Q&A, sayable/private fields, a ready-for-Vivia checklist, and logs every send and lead source, so Vivia sends from the record and the AI analyses it (B9)
- [Make Twenty ours](https://github.com/da5ater/alameen/issues/47): Opportunities hidden (Deal + stages replace it), Companies → Offices (broker list, developers), opens on Today; build order B2 → B10 → B5/B6/B8/B9 → B3/B4

## Not yet specified

- Visual chat-flow base for Vivia's reply canvas (Typebot, Botpress, Flowise, Langflow): licence, WhatsApp and Messenger, Twenty fit. Specifiable with the post-5-13 requirements search.

## Out of scope

- Business side: fee, law, broker registration, buyer interviews (set aside 2026-12-05).
- Pitching the content engine to Ava Yuergens: a separate effort, `idea verse/Projects/Content engine with Ava.md`, after battle-testing.






--- comment:
Core build charted as milestone **Core** (label `build`): #31 import Twenty, #32 run locally + verify skill, #33 Arabic RTL, #34 Tauri shell, #35 listings, #36 leads, #37 Desouq sample data. Tenant = Twenty's workspace (workspaceId already on every record). Autopilot full send is building them one by one.
