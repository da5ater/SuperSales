# B5 design (architect panel runner: sonnet)

Scope note. Issue #35 was rewritten on 2026-12-06: B5 is now FOUR objects (Property, Sighting, Listing, Area), built "in the `alameen` Twenty app, #43". The brief said one `listing` object; this design covers all four, with Listing as one of them. Paths below are relative to /home/mohamed/Personal/alameen (branch develop, Twenty v2.9.0).

## 0. Recommendation (one line)
Build the four objects as a Twenty APP (`packages/twenty-apps/alameen`, `defineObject`/`defineField`/`defineIndex`/`defineView`/`defineNavigationMenuItem`), registered as a TARBALL application registration flagged `isPreInstalled=true`. New workspaces get it from upstream's own hook; existing workspaces get it from upstream's own command. Core diff: zero Twenty source lines. Do not add standard objects in code, and do not hand-roll a metadata-service bootstrap.

## 1. How Twenty defines objects today, and the three paths

### 1a. Standard object in code (the `twenty-standard` application)
- Identity: a hard-coded UUID per object and per field in `packages/twenty-shared/src/metadata/constants/standard-object.constant.ts` (`STANDARD_OBJECTS`, line 7, 2751 lines; `person` at :1580; header says never mutate an id).
- Builders, one registry each: objects `.../twenty-standard-application/utils/object-metadata/create-standard-flat-object-metadata.util.ts` (`STANDARD_FLAT_OBJECT_METADATA_BUILDERS_BY_OBJECT_NAME`), fields `utils/field-metadata/build-standard-flat-field-metadata-maps.util.ts:58` (+ one `compute-<object>-standard-flat-field-metadata.util.ts` per object, ~25 of them), indexes `utils/index/`, views, view fields, nav items (`constants/standard-navigation-menu-item.constant.ts`), page layouts, plus a `*.workspace-entity.ts` in `packages/twenty-server/src/modules/<x>/`. A recent small standard object (`workflowAutomatedTrigger`) is named in 25 non-test files.
- Labels: `i18nLabel(msg\`...\`)` (`utils/i18n-label.util.ts`), source English, translated through lingui `.po` (`packages/twenty-server/src/engine/core-modules/i18n/locales/ar-SA.po`, e.g. "Blocklist" at :890-891).
- Sync: `TwentyStandardApplicationService.synchronizeTwentyStandardApplicationOrThrow` (`.../services/twenty-standard-application.service.ts:25`) computes the whole desired map and diffs it (`inferDeletionFromMissingEntities: true`, :76). Callers: `workspace-manager.service.ts:67` (new workspace) and `dev-seeder.service.ts:116` only. It is NOT run on upgrade; existing workspaces need a hand-written upgrade command (`packages/twenty-server/src/database/commands/upgrade-version-command/<ver>/`).
- Upstream is leaving this path: `twenty-standard-application.service.ts:15` "TODO completely deprecate this file once we've created the twenty-standard twenty-app manifest".

### 1b. Custom object through the metadata service (workspace-custom application)
Create via `ObjectMetadataService` / metadata GraphQL at workspace creation or in a command. Objects are `isCustom: true` and owned by the workspace's custom application. No universal-id manifest, so convergence is our job (look up by nameSingular, create or diff fields, handle rename and removal ourselves). Hook points are upstream files (`workspace-manager.service.ts` after :67, or `workspace.service.ts:871` area) so each is a merge-conflict line.

### 1c. Twenty app (what #43 chose) -- verified to work for exactly this
- Manifest = declarative desired state keyed by `universalIdentifier`. `ApplicationSyncService.synchronizeFromManifest` (`engine/core-modules/application/application-manifest/application-sync.service.ts:50`) runs the same from/to validate-build-run machinery the standard application uses. Re-run = converge; adding a field in a later version = diff.
- Objects/fields from a manifest are `isCustom: true`, owned by the app (`converters/from-object-manifest-to-universal-flat-object-metadata.util.ts:26`, `from-field-manifest-to-universal-flat-field-metadata.util.ts:95`).
- Auto-install on new workspace: `workspace.service.ts:871` calls `PreInstalledAppsService.installOnWorkspace` (`pre-installed-apps/pre-installed-apps.service.ts:20-47`), which installs every `applicationRegistration` with `isPreInstalled = true`. Existing workspaces: `install-pre-installed-apps` command (`database/commands/install-pre-installed-apps.command.ts`, comment on the entity at `application-registration.entity.ts:128-131` says backfill is its job; extends the active-or-suspended iterator).
- Adding relations/fields to Person from the app is a supported pattern: `packages/twenty-apps/examples/postcard/src/fields/post-cards-on-person.field.ts` (field on `STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person` + inverse on the app object). This is exactly B6's need.
- Gaps to design around (all verified):
  1. `isPreInstalled` has no API/CLI setter (only the entity column, added in `2-1-instance-command-fast-1776886452831-...`). We set it by one SQL UPDATE after `twenty deploy`.
  2. Install skips `sourceType LOCAL` (`application-install.service.ts:87-93`); needs TARBALL (or NPM + `APP_REGISTRY_URL`). Use TARBALL (`twenty deploy` -> `ApplicationTarballService.uploadTarball`).
  3. Same version re-install throws `APP_ALREADY_INSTALLED` (`application-install.service.ts:205`); `installOnWorkspace` catches and only logs, and `workspace.service.ts:871-878` swallows failures as "Non-critical". So a new workspace can silently lack Listings. Needs a test (invariant I2) and a post-create check.
  4. Install needs `engines.twenty` compatible server version and a version bump for every schema change (semver must increase, `:196-215`).
  5. Logic functions need `LOGIC_FUNCTION_TYPE=LOCAL`; the default is DISABLED outside NODE_ENV=development (`twenty-config/config-variables.ts:565-568`). The desktop shell (B4) must set it. Objects/fields do not need it; the derived-value and freshness functions do.
  6. Labels are not translated (see section 3).
  7. Manifest has no per-field `isUIReadOnly`, no CHECK constraints, no partial unique index (`IndexManifest` has `isUnique`, `fields`, `indexType` only; `packages/twenty-shared/src/application/indexManifestType.ts`).

### Comparison
| | A standard in code | B metadata service bootstrap | C app (recommended) |
|---|---|---|---|
| Upstream-merge cost | High: edits in ~8 shared registries; `standard-object.constant.ts` 2751 lines; each upstream release touches neighbours. B6 edits `compute-person-standard-flat-field-metadata.util.ts` (core Person) | Medium: 2 hook lines in upstream service files + our code in a new dir | Zero: new dir `packages/twenty-apps/alameen`; `alameen/dev/` script is ours |
| New workspace | Free (standard sync) | Our hook, our idempotency | Upstream hook (`workspace.service.ts:871`) |
| Existing workspace | Hand-written upgrade command calling the sync | Our command | Upstream command `install-pre-installed-apps` |
| Re-run / schema change | Whole-map diff, good | Hand-rolled | Manifest diff, good (version bump) |
| Arabic labels | `msg` + `.po` (churns with upstream Crowdin extract), or raw Arabic as the source string | Raw string | Raw string |
| B6 relations | Edit core Person builders + ids | Metadata API calls, order-dependent | `defineField` on person, pair with our objects, same app |
| Deletion risk | `inferDeletion` removes anything missing from the map | None built in | Uninstall removes app-owned entities only |
| Direction of upstream | Deprecating | n/a | Where upstream is going |
Verdict: C. Cost of C is one operational artifact (registration row + flag) instead of source edits; that cost lives in `alameen/`, not in Twenty files.

## 2. Data shape
Naming rules from the validator: lowercase-camel names, reserved words forbidden (`packages/twenty-shared/src/metadata/constants/reserved-metadata-name-keywords.constant.ts`: avoid `type`, `address`, `link`, `links`, `event`, `index`, `search`, `object`, `field`). So `propertyKind`, `locationNote`, `postUrl`.
Stable keys: every object, field, select option carries a committed UUID in `src/ids.ts` (never regenerated). Select `value` = SCREAMING_SNAKE English key, `label` = Arabic. Values never change after release (rename only the label).
All Arabic text below is the label; the key is in backticks. Colors are builder's pick.
`required` = `isNullable:false` (maps to NOT NULL, `generate-column-definitions.util.ts:167`). Postgres enums back every SELECT (`workspace-schema-enum-operations.util.ts`).

### Property (عقار) `property`/`properties`, icon IconHome, label identifier `title`
- title TEXT required (عنوان مختصر), manual short label (e.g. "شقة ٣ غرف شارع X").
- propertyKind SELECT required (النوع): `APARTMENT` شقة, `HOUSE` بيت, `VILLA` فيلا, `LAND` أرض, `SHOP` محل, `OFFICE` مكتب, `OTHER` أخرى. default `APARTMENT`.
- area RELATION many-to-one -> Area (المنطقة), onDelete RESTRICT, inverse `properties` on Area. required (see I8).
- street TEXT (الشارع), mainStreet BOOLEAN default false (على شارع رئيسي), corner BOOLEAN default false (ناصية).
- sizeM2 NUMBER float 1 decimal, nullable (المساحة م²); rooms NUMBER int nullable (الغرف).
- receptionLayout SELECT nullable (الريسبشن): `SEPARATE` منفصل, `OPEN` مفتوح, `NONE` بدون. (final list from vault `06 System/Data model.md`; builder must read it, I could not reach the vault.)
- floor NUMBER int nullable (الدور), notTopFloor BOOLEAN nullable (ليس الأخير) -> null means unknown, not false.
- landShareText TEXT nullable (نصيب الأرض; input like "٣ قيراط"), landShareQirat NUMBER float nullable (القراريط, 0-24), view SELECT nullable (الإطلالة): `STREET` شارع, `GARDEN` حديقة, `SIDE` جانبية, `BACK` خلفية.
- Papers: licenseStatus SELECT nullable (الرخصة): `LICENSED` داخل الرخصة, `RECONCILED` خالصة التصالح, `DEMOLITION_LICENSE` رخصة إزالة, `URBAN_ZONE` حيز عمراني, `OTHER`. registeredInNameOf TEXT (باسم من), hasCoOwners BOOLEAN default false (ورثة أو شركاء), coOwnersNote TEXT nullable.
- finishing SELECT nullable (التشطيب), 8 levels in order, ordered by `position`: `BRICK` على الطوب, `PLASTERED` محارة, `PAINTED` مدهون, `SEMI_FINISHED` نصف تشطيب, `FINISHED` تشطيب, `SUPER_FINISHED` سوبر لوكس, `ULTRA` ألترا لوكس, `FIRST_RESIDENT` أول ساكن. (names to be checked against the vault list; 8 levels is the contract.)
- Building: newTower BOOLEAN (برج جديد), hasLift BOOLEAN (أسانسير), ownersAssociation BOOLEAN (اتحاد ملاك), metersNote TEXT (العدادات).
- Four proofs as flags, all BOOLEAN default false (إثبات): `proofOwnership`, `proofLicense`, `proofPhotos`, `proofVisit` -- exact four from the vault; names are keys, labels per vault. Not nullable: false means "not proven".
- furnished BOOLEAN nullable (مفروشة), rented BOOLEAN default false (مؤجرة), rentAmount CURRENCY nullable (الإيجار), handoverText TEXT nullable (التسليم), usage SELECT nullable (الغرض): `LIVING` سكن, `INVESTMENT` استثمار.
- Relations out: sightings (ONE_TO_MANY, الظهورات), listings (ONE_TO_MANY, العروض).
- B9 later adds media/posts on Property; leave `position` and search enabled (`isSearchable: true`).

### Sighting (ظهور) `sighting`/`sightings`, append-only record (#42), label identifier `title`
- title TEXT required (auto "<property title> · <date>" by the derived function, user may type anything meanwhile).
- property RELATION many-to-one -> Property required, onDelete CASCADE.
- source SELECT required (المصدر): `OWNER` المالك, `OTHER_OFFICE` مكتب آخر, `GROUP_POST` جروب (بوست), `SIGN` يافطة, `OUR_DEAL` صفقتنا, `REFERRAL` ترشيح.
- postUrl LINKS nullable (رابط البوست). Rule: required when source=GROUP_POST (I7).
- poster RELATION many-to-one -> Person nullable (الناشر), onDelete SET_NULL, inverse `postedSightings` on Person (B6 owns the rest of Person).
- seenAt DATE_TIME required default now (تاريخ الظهور) -- when it was seen. recordedAt = the built-in `createdAt` (#42 seenAt vs recordedAt). A backfill sets seenAt, never createdAt.
- price CURRENCY required (السعر), currency EGP, as posted. priceUnit SELECT required default `TOTAL` (وحدة السعر): `TOTAL` إجمالي, `PER_M2` للمتر, `PER_QIRAT` للقيراط.
- Derived, written by the function in unit U3, never by users: priceTotal CURRENCY nullable (الإجمالي), pricePerM2 CURRENCY nullable (سعر المتر).
Computed price per m^2 decision: Twenty has no computed/formula field. The only generated-column support is `TS_VECTOR` with `asExpression` (`FieldMetadataTsVectorSettings`, `packages/twenty-shared/src/types/FieldMetadataSettings.ts`), unusable for numbers. A view cannot compute either. We store it, because dashboards, filters and the Area rollup need a numeric column. It is a pure function of (price, priceUnit, property.sizeM2): TOTAL -> priceTotal=price, pricePerM2=price/size; PER_M2 -> pricePerM2=price, priceTotal=price*size; PER_QIRAT -> priceTotal and pricePerM2 stay null (a qirat price is a land price, not a built-m² price; mixing it would corrupt the Area rollup). Null size -> nulls, never 0 or a guess. Recomputed on Sighting create/update and on Property.sizeM2 update, so the stored values cannot disagree with the inputs for longer than one event.
Price history: Property record page shows its Sightings sorted by seenAt (view on the relation). That meets "several Sightings at different prices with visible price history".

### Listing (عرض) `listing`/`listings`, label identifier `title`
- title TEXT required (derived default from property title).
- property RELATION many-to-one -> Property required, onDelete RESTRICT; inverse `listings` on Property.
- owner RELATION many-to-one -> Person (المالك) required, onDelete RESTRICT, inverse `ownedListings` on Person. B5 defines the pair so B6's "seller owns listings" only adds role fields.
- askingPrice CURRENCY required (السعر المطلوب); bottomPrice CURRENCY nullable (أقل سعر). All fields visible to every user per #38, no field permissions.
- nextDropAt DATE nullable + nextDropPrice CURRENCY nullable (جدول التخفيض, optional): both or neither (I7). Single "next step" instead of a schedule array: editable in the UI, no JSON blob; after it fires the user sets the next one. Past steps live in the Twenty timeline.
- downPaymentPercent NUMBER type=percentage nullable (المقدم %), installmentYears NUMBER int nullable (سنوات التقسيط): both or neither (I7).
- negotiable BOOLEAN default false (قابل للتفاوض).
- status SELECT required default `AVAILABLE` (الحالة): `AVAILABLE` متاح, `RESERVED` محجوز, `SOLD` تم البيع, `WITHDRAWN` مسحوب, `UNCONFIRMED` غير مؤكد. Set of five, no free text.
- listedAt DATE_TIME required default now (تاريخ العرض) and lastConfirmedAt DATE_TIME required default now (آخر تأكيد). Months on market is NOT stored (it changes with the clock, a stored value goes stale); show `listedAt` with RELATIVE display and filter with Twenty's relative date filters.
- unconfirmedSince DATE_TIME nullable, written only by the freshness job; non-null iff status=UNCONFIRMED (I7).
- otherOfficesCount NUMBER int default 0 (مكاتب أخرى), derived by U3 as the number of distinct posters of OTHER_OFFICE Sightings on the Property in the last 30 days.
- bumpFrequency SELECT default `NONE` (التجديد): `NONE` لا, `WEEKLY` أسبوعي, `EVERY_FEW_DAYS` كل أيام, `DAILY` يومي.
- Price changes with dates: Twenty's timeline activity already records each field update with timestamp and actor. B5 does not add a fifth object; if the research session wants queryable history it is a later ListingPriceChange append-only object (additive, no rework).
- Illegal-by-design: SOLD/WITHDRAWN listings are terminal; reopening is a new Listing row. A Property may have many Listings over time but at most one with status in (AVAILABLE, RESERVED, UNCONFIRMED) (I7; no partial unique index in the SDK, so a DB-event function flags the second one).

### Area (منطقة) `area`/`areas`, label identifier `name`
- name TEXT required, UNIQUE index (defineIndex isUnique) so one Area cannot be created twice.
- ring SELECT required (النطاق): `CITY` مدينة دسوق, `VILLAGES` قرى, `GOVERNORATE` المحافظة.
- Derived by cron U4, never typed: medianPricePerM2 CURRENCY, pricePerM2SampleCount NUMBER int, pricePerM2UpdatedAt DATE_TIME. Basis: Sightings with pricePerM2 not null in the last 90 days (window is a constant in the function, documented). "and deals" is added when the Deal object exists; the function takes sources as a list.
- Inverse relations: properties (from Property.area). B6 adds Wish.areas the same way.
- Seed: a first run creates nothing; the Area list is data entry, except one row "غير محدد" `UNKNOWN` per workspace is created by the post-install function so Property.area is always satisfiable.

### Indexes (`defineIndex`, #43 point 2)
Relation FKs are indexed by Twenty. Add: Sighting(property, seenAt desc), Listing(status), Listing(lastConfirmedAt) for the freshness scan, Property(area), Sighting(poster). Unique: Area(name).

### Views and side menu (`defineView`, `defineNavigationMenuItem`)
Per object an INDEX view with Arabic name and sensible columns; the nav item `NavigationMenuItemType.OBJECT` with `targetObjectUniversalIdentifier` (`packages/twenty-shared/src/application/navigationMenuItemManifestType.ts`) so the sidebar shows the Arabic `labelPlural`. Saved filters for the Done-when: Property by area, finishing, the four proofs; Listing by price and status.

## 3. Arabic
- Standard objects: label is English source text; at read time `resolveObjectMetadataStandardOverride` (`engine/metadata-modules/object-metadata/utils/resolve-object-metadata-standard-override.util.ts:26-61`) looks the label up in lingui by `generateMessageId(label)` for the user's locale, falling back to the stored text. Field twin: `field-metadata/utils/resolve-field-metadata-standard-override.util.ts:21-60`.
- Custom/app objects: `if (objectMetadata.isCustom) return objectMetadata[labelKey]` (`:26-28`, field `:21-23`). No lingui lookup, no per-locale override. Therefore the Arabic strings ARE the stored labels and show in Arabic for every user regardless of locale. This is acceptable: Al-Amin's workspaces are Arabic. If a second language is ever needed, that is a new problem (translations only exist for standard entities).
- So: write `labelSingular: 'عقار'` etc. directly in the manifest; select option `label` Arabic; field `label` Arabic; `description` Arabic. API names and select values stay English ASCII.
- Side menu: from the nav item above; for standard menu items Twenty's own entries still follow the `ar-SA` locale (`ar-SA.po` exists), so the whole sidebar is Arabic when the member's locale is ar-SA and ours show Arabic always.
- RTL layout of the front is outside B5 (verify only that labels render).
- If the owner insists on `.po`-style translation for our entities: that requires path A and the `.po` churn; not recommended.

## 4. Decomposition and invariants
Order, each unit ends in a command a reviewer can run.
- U0 Spike (go/no-go for the path): app `alameen` with ONE object (Property, title only) -> `twenty build` -> `twenty deploy` -> SQL flag -> create a new workspace (sign up) -> object exists; run `install-pre-installed-apps` on the seeded Apple workspace -> object exists; run again -> no change, no error. Needs `LOGIC_FUNCTION_TYPE` check later in U3, not here. If U0 fails, fall back to B (metadata service in a command) with the same manifest-shaped data.
- U1 Schema: 4 objects, all fields, selects, indexes, relations incl. Person inverse fields (`ownedListings`, `postedSightings`), Arabic labels, views, nav items. No logic functions. Version bump.
- U2 Derived values (pure function module + DB-event functions): sighting pricing, otherOfficesCount, one-active-listing flag, both-or-neither flags. Unit tests on the pure function; one integration test.
- U3 Area rollup cron.
- U4 Freshness job: cron, one bulk update by filter (not a loop, #43 point 3): lastConfirmedAt < now-30d and status AVAILABLE -> UNCONFIRMED + set unconfirmedSince + create a call Task for the owner; after the escalation window -> WITHDRAWN. Clock is injected (`now` argument) so tests move it.
- U5 Verify skill steps (below).
U2-U4 only touch app files; U1 may merge alone.

Hard invariants (builder meets, reviewer tests; each is a command or a UI step):
I1 New workspace: sign up/create a workspace after the app is registered; within the activation flow the workspace has the four objects, Arabic nav entries, Person has `ownedListings`.
I2 Not silent: if install fails for a new workspace the failure is visible. Builder adds an assertion in `alameen/dev/` doctor (workspace has objects named property/sighting/listing/area) because core swallows it (`workspace.service.ts:871-878`).
I3 Existing workspace: Apple dev workspace has no Listings before; after `install-pre-installed-apps` it has all four with the same universal ids as a fresh workspace.
I4 Idempotent: second run of the command changes zero metadata rows (compare `core.fieldMetadata` ids and `updatedAt` before/after) and logs no error beyond the already-installed notice.
I5 Upgrade path: bump version with one new field, rerun -> field appears, existing rows intact (the B6 shape).
I6 Workspace boundary: a Listing created in workspace W1 is invisible from W2's API token and W2's schema (different `workspace_*` schema, `getWorkspaceSchemaName`); no object has a `tenant_id` (#43 point 4).
I7 Data rules enforced by what Twenty can enforce, tested at the API: required fields reject null (NOT NULL), unknown select value rejected (Postgres enum), duplicate Area name rejected (unique index), Listing without property or owner rejected (verify: relation `isNullable:false` becomes NOT NULL on the join column; if Twenty ignores it for relations the fallback is the flag function and the test asserts the flag). Rules Twenty cannot constrain (bottom<=asking, both-or-neither pairs, GROUP_POST needs postUrl, one active Listing per Property, unconfirmedSince iff UNCONFIRMED) are checked by the U2 function which sets `dataIssue`-style visibility: add Listing.needsReview BOOLEAN default false plus reviewNote TEXT; tests create each violation and assert needsReview=true. We say plainly: these are detected, not impossible.
I8 Area required for Property: Property.area created without area is rejected or lands on the UNKNOWN row; one of the two, tested.
I9 Derived values: for each (unit, size) combination in a table test the stored priceTotal/pricePerM2 equal the pure function; PER_QIRAT leaves both null; null size leaves both null; changing Property.sizeM2 updates its Sightings.
I10 Freshness with moved clock: Listing lastConfirmedAt=now-31d -> after the job UNCONFIRMED, unconfirmedSince set, exactly one Task for the owner; run again -> still one Task (idempotent, key = listing id + unconfirmedSince); a 29d listing untouched; SOLD/WITHDRAWN untouched.
I11 Done-when scenario in Arabic UI: Property with Sightings at 3 prices shows all three ordered; lists filter by area, price, finishing and each proof.
I12 Core diff: `git diff upstream-base -- packages ':!packages/twenty-apps/alameen'` has no Twenty source change from B5 (the reviewer runs it). If the builder had to touch core, the PR says why (#43).

Verify skill (`.claude/skills/verify/verify.mjs` on `b2-local-run-verify`; STEPS list at ~:57, steps are `{ name, run({page, expect}) }`, unique-name rule `Verify Probe<millis>`, console/GraphQL error trap, soft-delete cleanup):
- Add `features/listings.md` and a new section in `SKILL.md` ("Listings").
- Precondition (not a step, in `alameen/dev/up.sh` or a new `alameen/dev/install-app.sh`): build and deploy app, flag, run `install-pre-installed-apps`. `--doctor` gains the check "workspace has objects property/sighting/listing/area".
- Steps appended after `delete-person`: `open-properties` (click the Arabic sidebar entry, URL `/objects/properties`), `create-property` (title `Verify Probe<ms>`, area UNKNOWN), `add-sightings` (three Sightings at 2.1m, 2.0m, 1.9m, seenAt different), `price-history-visible` (reload, assert the three rows ordered, assert pricePerM2 shown), `create-listing` (owner = the probe person), `filter-by-proof`, `freshness-clock` (GraphQL update lastConfirmedAt back 31 days, invoke the cron function once through `twenty exec` / the logic-function exec endpoint, reload, assert status `غير مؤكد` and the task), `cleanup` (soft-delete the probe records, reload, assert absent).
- A second script `verify-new-workspace.mjs` (or step group) signs up a fresh workspace and asserts I1 and I6 against two tokens. `ALLOWED_CONSOLE_ERRORS` unchanged.
- Memory: the stack already measures ~1.9 GB; the app adds no process (logic function LOCAL runs in the server). Do not start a second stack for the new-workspace test; create the second workspace in the same stack.

## 5. Risks and what I did not verify
- Not run: no server, no build, nothing installed (RAM). U0 exists to turn the install-path claims into facts before 1-2 days of schema work.
- Tarball install path with `isPreInstalled` has no automated test I could find; treat as unproven until U0.
- `LOGIC_FUNCTION_TYPE=LOCAL` runs user code in the server process; fine for single-user desktop, revisit before multi-tenant SaaS.
- Exact vault option lists (reception layout, four proofs, finishing names, view) are not in issue text; builder reads vault `06 System/Data model.md` and keeps the keys/labels there. The keys here are placeholders, but the shape (type, nullability, default) is the contract.
- B6 interest relation (buyer interested in listings) is many-to-many; Twenty needs a junction object (`junctionTargetFieldId`, FieldMetadataSettings.ts). B5 leaves it alone; B6 adds `ListingInterest` in the same app. Nothing in this design blocks it.
