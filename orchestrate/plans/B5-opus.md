# B5 design (opus runner): Property, Sighting, Listing, Area as the `alameen` Twenty app

Goal: every workspace of our Twenty v2.9.0 fork gets the Desouk market objects with Arabic labels, existing workspaces get them by one rerunnable command, and `git merge upstream` stays as cheap as it is today. Smallest change that meets it: a Twenty app (twenty-sdk manifest) outside `packages/`, registered once as a tarball with Twenty's own `isPreInstalled` flag, and backfilled with Twenty's own `install-pre-installed-apps` command. Core diff: zero lines.

Scope note. The kickoff says "a `listing` object". Issue #35 was rewritten on 2026-12-06 (#38 resolution) and now asks for four objects (Property, Sighting, Listing, Area) plus the 30-day freshness job, built in the `alameen` app (#43). This design follows the issue. If the parent wants Listing only, units U3 and U5 still stand alone, but Listing then has nothing to point at (it is "our offer on a Property").

All paths below are relative to `/home/mohamed/Personal/alameen` (branch `develop`, Twenty v2.9.0) unless they start with `/`.

## 1. How Twenty adds objects today, and which path fits the fork

### What exists in v2.9.0

Twenty 2.x treats everything as an *application*. Workspace creation runs, in order:

- `WorkspaceManagerService.init` creates the schema, then `applicationService.createTwentyStandardApplication` and `synchronizeTwentyStandardApplicationOrThrow` (packages/twenty-server/src/engine/workspace-manager/workspace-manager.service.ts:46-71). The standard objects are one big in-code application.
- After activation, `prefillCreatedWorkspaceRecords` prefills companies, people, workflows, opportunities, dashboards, then calls `preInstalledAppsService.installOnWorkspace(workspaceId)` inside a try/catch that only logs: "Non-critical: failed to install pre-installed apps" (packages/twenty-server/src/engine/core-modules/workspace/services/workspace.service.ts:822-878).
- `PreInstalledAppsService.installOnWorkspace` installs every `applicationRegistration` row with `isPreInstalled = true` and swallows per-app errors (packages/twenty-server/src/engine/core-modules/application/pre-installed-apps/pre-installed-apps.service.ts:22-47).
- Backfill for workspaces that existed before: the instance command `install-pre-installed-apps`, "Idempotent" by its own description (packages/twenty-server/src/database/commands/install-pre-installed-apps.command.ts:8-40), registered at packages/twenty-server/src/database/commands/database-command.module.ts:106.
- `isPreInstalled` is a plain column, default false (packages/twenty-server/src/engine/core-modules/application/application-registration/application-registration.entity.ts:130-131; migration 2-1-instance-command-fast-1776886452831). Nothing in the API sets it: grep finds no writer outside the migration. One SQL UPDATE flips it.
- Install path: `ApplicationInstallService.installApplication` skips `LOCAL` (dev watcher) and `OAUTH_ONLY` registrations (application-install.service.ts:86-105), so only `TARBALL` or `NPM` registrations can be pre-installed. It resolves the package, refuses an equal or lower version (`APP_ALREADY_INSTALLED`, `CANNOT_DOWNGRADE_APPLICATION`, :189-216), then `applicationSyncService.synchronizeFromManifest` diffs the manifest against the workspace and migrates it (:235-240). On a first-install failure it uninstalls again (:264-276).
- Tarball registration: `uploadAppTarball` mutation, guarded by `MARKETPLACE_APPS` permission and owned by the caller's workspace (application-registration.resolver.ts:245-283). `uploadTarball` upserts by `universalIdentifier` and refuses a version that is not higher (application-tarball.service.ts:121-160). The file is read back by id for any target workspace (application-package-fetcher.service.ts:165-187).
- The SDK CLI: `twenty app:publish --private` builds and uploads the tarball; it does not install (packages/twenty-sdk/src/cli/commands/app/index.ts:12-28, operations/deploy.ts:40). `app:install` installs on the CLI's remote.

Standard objects in code, for comparison: the opportunity object alone touches 36 files under `packages/twenty-server/src/engine/workspace-manager/twenty-standard-application/` (field builder compute-opportunity-standard-flat-field-metadata.util.ts is 475 lines with `i18nLabel(msg\`…\`)` labels, :38-79), its ids live in the 2,751-line registry packages/twenty-shared/src/metadata/constants/standard-object.constant.ts (opportunity at :1393), plus `packages/twenty-server/src/modules/opportunity/standard-objects/opportunity.workspace-entity.ts`, views, view fields, page layouts and navigation builders. Existing workspaces pick up standard changes through the versioned upgrade commands under `packages/twenty-server/src/database/commands/upgrade-version-command/`.

Custom objects through the metadata API: `ObjectMetadataService` builds an object plus its default relations (packages/twenty-server/src/engine/metadata-modules/flat-object-metadata/utils/from-create-object-input-to-flat-object-metadata-and-flat-field-metadatas-to-create.util.ts, build-default-relation-flat-field-metadatas-for-custom-object.util.ts). Ids are generated per workspace; nothing diffs a later change for you.

### Three paths compared

| | A. Standard object in core | B. Metadata service from a fork command | C. Twenty app, pre-installed tarball (recommended) |
|---|---|---|---|
| Where the code lives | ~40 files inside upstream's hottest folders, plus the shared 2,751-line id registry | A fork-owned Nest command and a hook in `workspace.service.ts` (or a call added to `WorkspaceManagerService.init`) | `alameen/app/` (new folder, not under `packages/`). Zero lines in `packages/` |
| `git merge upstream` cost | Conflicts on every release that touches the standard app, the registry, or lingui catalogs. Upstream rewrote this layer in 2.x once already | A few lines in upstream files (module registration, the hook). Small but permanent | None at merge time. On a Twenty bump, bump `twenty-sdk` to the same version and fix compile errors, if any |
| New workspaces | Automatic | Only through our hook | Automatic through Twenty's own pre-install (workspace.service.ts:871) after the registration exists |
| Existing workspaces | Write an upgrade command per change | Write an imperative migration command per change (find by name, create if missing) | Bump `version`, publish, rerun `install-pre-installed-apps`. Twenty computes the diff (application-install.service.ts:235-240) |
| Arabic labels | English `msg\`\`` source + `ar-SA` catalog entries. Real per-locale i18n, but the generated catalogs (packages/twenty-server/src/engine/core-modules/i18n/locales/generated/ar-SA.ts) conflict on every merge | Arabic strings stored as labels, shown verbatim (custom path) | Same as B: Arabic in the manifest, shown verbatim in every locale |
| B6 relations on Person | Edit Person's standard field list (upstream conflict magnet) | Imperative relation creation | `defineField` on `STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person`, as the postcard example does (packages/twenty-apps/examples/postcard/src/fields/post-cards-on-person.field.ts:8-22, recipient-on-post-card.field.ts:29-44) |
| Jobs (freshness, roll-ups) | Core jobs/crons | Core jobs/crons | `defineLogicFunction` with `cronTriggerSettings` / `databaseEventTriggerSettings { eventName, updatedFields }` (packages/twenty-shared/src/application/logicFunctionManifestType.ts:6-28) |
| Reverse | Hard | Hand-written | `app:uninstall` |

Pick C. It is the only path with no recurring merge cost, and the only one where a schema change on existing workspaces is "bump and rerun" instead of a hand-written migration. It is also what #43 already decided. Twenty's own internal apps (packages/twenty-apps/internal/twenty-partners, self-hosting) are built this way.

Costs of C that the builder must handle, each with evidence:

1. No API sets `isPreInstalled`. The lever script runs one `UPDATE core."applicationRegistration" SET "isPreInstalled" = true WHERE "universalIdentifier" = $APP_ID`. Dev-only SQL into the core schema; acceptable for a script, and it lives next to the other dev scripts.
2. Pre-install at workspace creation swallows failures (workspace.service.ts:870-878, pre-installed-apps.service.ts:38-44). A workspace can come up without our objects and nothing fails. The lever's `--check` mode must assert the end state per workspace, and verify's doctor must call it.
3. Rerunning the backfill on a workspace already at the version makes `installApplication` throw `APP_ALREADY_INSTALLED` (application-install.service.ts:202-207), which the service logs as "Failed to install". End state is right, logs look red. The lever skips the backfill when every workspace is already at the package version, so a clean rerun prints no errors.
4. The registration is owned by one workspace (`ownerWorkspaceId`, application-tarball.service.ts:162-175) and the tarball is a file in that workspace's storage. Deleting the owner workspace would orphan the tarball. Fine for dev and for the single-workspace desktop; record it for SaaS.
5. Chicken and egg on a fresh install: uploading needs an existing workspace, so the first workspace of a fresh install is always created before the registration exists. It gets the app through the backfill, not through pre-install. Pre-install only helps the second and later workspaces. The lever handles both, so B4 (desktop first run) calls the same lever after the first sign-up.
6. Publishing needs an API key. In dev, Twenty ships a long-lived API-key JWT for the seeded Apple workspace (packages/twenty-apps/examples/postcard/vitest.config.ts:5-8), valid with the dev `APP_SECRET`. The lever uses it in dev. On desktop (B4) the lever needs a minted key or a fork command; decide in B4, not here.
7. App manifests cannot express check constraints, partial indexes (`IndexManifest` has no where clause, packages/twenty-shared/src/application/indexManifestType.ts:4-9), or computed columns. Section 2 designs around that.
8. CI runs `nx affected` only. `alameen/app/` is not an nx project, so the B5 PR adds an app job (lint, typecheck, vitest) to `.github/workflows/ci.yaml`.

Where the app lives: `alameen/app/` at the repo root, not `packages/twenty-apps/alameen` as #43 wrote. Reason: the B2 `up.sh` stamps the whole `packages/` tree and rebuilds server and front when it changes (alameen-b2 `.claude/skills/verify/SKILL.md`, Launch). An app edit under `packages/` would cost a multi-minute rebuild on a 7 GB machine although the server did not change. Under `alameen/` it costs a republish of seconds. Both are conflict-free for upstream. If the parent prefers #43's literal path, the only change is excluding that folder from the stamp.

The app is a standalone yarn project (own `package.json`, `yarn.lock`, `.yarnrc.yml`, like packages/twenty-apps/examples/hello-world), with `twenty-sdk` and `twenty-client-sdk` pinned to `2.9.0`, the server's version (packages/twenty-sdk/package.json:3), and `engines.twenty` set so `validateServerCompatibility` accepts it (application-install.service.ts:134-153).

## 2. Data shape

Rules that shape every field:

- Every object, field, view, view field, nav item, index and logic function has a fixed `universalIdentifier` (v4 UUID generated once, kept in `alameen/app/src/ids.ts`). They are the identity across versions; never regenerate one. Never rename or remove a field in one version (expand, migrate, contract, per #42), because a removed field is dropped on sync.
- Field `name`s are English camelCase; `type` and `address` are reserved (packages/twenty-shared/src/metadata/constants/reserved-metadata-name-keywords.constant.ts, applied at validate-flat-field-metadata-name.util.ts:58), hence `propertyType`.
- Select option `value`s are stable English UPPER_SNAKE keys (enforced: validate-enum-flat-field-metadata.util.ts:155-163); labels are Arabic, at most 63 characters, no comma (:77, :92). `position` is the display order.
- Money is `CURRENCY` with default currency `EGP` (packages/twenty-shared/src/constants/CurrencyCode.ts:42) and `settings.format: 'short'` (FieldMetadataSettings.ts:23, 31-34), so 3,000,000 shows as "EGP 3M". A user can still pick another currency; accepted, since it is a display unit and nothing sums across currencies in B5.
- SELECT defaults use the quoted form `"'AVAILABLE'"` (packages/twenty-apps/internal/twenty-partners/src/objects/partner-content.object.ts:44).
- Facts we may not know are nullable SELECTs with no default: empty means unknown. No `UNKNOWN` option.
- Relations are nullable. Twenty's table "add row" creates a record first and fills it after (inferred from the create-then-edit UI), so a NOT NULL foreign key would break creating a Sighting from its own table. Orphans are surfaced by a saved view instead (see views).

### Area (منطقة / المناطق), `area` / `areas`, icon IconMap

| field | type | Arabic label | notes |
|---|---|---|---|
| name | TEXT, label identifier | الاسم | الشركات، الاستاد، دحروج … |
| ring | SELECT, not null, default DESOUK_CITY | النطاق | DESOUK_CITY مدينة دسوق · VILLAGE قرية · GOVERNORATE باقي المحافظة |
| medianPricePerM2 | CURRENCY, nullable | متوسط سعر المتر | derived, written only by the nightly roll-up (U4) |
| properties | RELATION ONE_TO_MANY → Property.area | العقارات | |

### Property (عقار / العقارات), `property` / `properties`, icon IconBuildingCommunity

| field | type | Arabic label | notes |
|---|---|---|---|
| name | TEXT, label identifier | الاسم | e.g. شقة ١٥٠م الاستاد |
| propertyType | SELECT, not null, default APARTMENT | النوع | APARTMENT شقة · HOUSE بيت · BUILDING_LAND أرض مباني · AGRICULTURAL_LAND أرض زراعية · SHOP محل · BUILDING عمارة · FACTORY مصنع |
| area | RELATION MANY_TO_ONE → Area, SET_NULL | المنطقة | |
| street | TEXT | الشارع | |
| onMainStreet | BOOLEAN, default false | على شارع رئيسي | |
| isCorner | BOOLEAN, default false | ناصية | |
| sizeM2 | NUMBER int | المساحة (م²) | |
| rooms | NUMBER int | الأوض | |
| receptionLayout | SELECT nullable | الريسبشن | ONE_PIECE قطعة · TWO_PIECES قطعتين · THREE_PIECES ٣ قطع (values are a guess: Mohamed confirms) |
| floor | NUMBER int | الدور | 0 = أرضي |
| isTopFloor | BOOLEAN, default false | الدور الأخير | the selling point is "not the top floor"; store the fact, show the negation in copy |
| landShareM2 | NUMBER | حصة في الأرض (م²) | |
| views | MULTI_SELECT | الإطلالة | NILE_DIRECT نيل مباشر · OPEN مفتوحة |
| licenceStatus | SELECT nullable | الترخيص | LICENSED مرخص · INSIDE_LICENCE داخل الرخصة · RECONCILED خالصة التصالح · REMOVAL_ORDER رخصة إزالة · URBAN_ZONE داخل الحيز العمراني · NONE بدون ترخيص |
| titleHolder | TEXT | باسم مين | |
| coOwners | TEXT | ورثة أو شركاء لازم يوافقوا | empty means none; no separate boolean to fall out of sync |
| finishing | SELECT nullable | التشطيب | ON_BRICK على الطوب · HALF نص تشطيب · THREE_QUARTERS تلت تربع · LUX لوكس · SUPER_LUX سوبر لوكس · ULTRA_LUX ألترا لوكس · KEY_READY ع المفتاح · FIRST_OCCUPANT أول ساكن / غير مجروحة (positions 0-7 keep the scale order) |
| isNewTower | BOOLEAN, default false | برج جديد | |
| lift | SELECT nullable | الأسانسير | NONE مفيش · WORKS شغال · NOT_WORKING عطلان |
| ownersAssociation | BOOLEAN, default false | اتحاد ملاك | |
| hasElectricityMeter / hasWaterMeter / hasGasMeter | BOOLEAN, default false | عداد كهربا / عداد مية / عداد غاز | three booleans, because "all meters" must be filterable with AND; a MULTI_SELECT filter only offers "contains any" |
| readyToMoveIn | BOOLEAN, default false | جاهز للسكن | |
| furnishing | SELECT nullable | الفرش | APPLIANCES بالأجهزة · FURNISHED مفروشة |
| monthlyRent | CURRENCY nullable | الإيجار الحالي | a value means "currently rented"; no `isRented` boolean, so rented-without-rent cannot be stored |
| immediateHandover | BOOLEAN, default false | استلام فوري | |
| purpose | SELECT nullable | سكن ولا استثمار | LIVING سكن · INVESTMENT استثمار |
| notes | RICH_TEXT | ملاحظات | |
| sightings | RELATION ONE_TO_MANY → Sighting.property | الظهورات | the price history |
| listings | RELATION ONE_TO_MANY → Listing.property | عروضنا | |

The four proofs are not stored as four more flags. Three of them already have a richer source field, and a copy could disagree with it (proof "inside the licence" = true while `licenceStatus` = REMOVAL_ORDER). Each proof is a filter on its source:

- inside the licence: `licenceStatus` is any of LICENSED, INSIDE_LICENCE, RECONCILED (Mohamed confirms which statuses count);
- all meters: the three meter booleans are true;
- lift works: `lift` = WORKS;
- ready to move in: `readyToMoveIn` = true.

A saved view "الضمانات الأربعة" applies all of them as one AND group (`defineView` filters, converters from-view-filter-manifest-to-universal-flat-view-filter.util.ts and from-view-filter-group-manifest-to-universal-flat-view-filter-group.util.ts).

### Sighting (ظهور / الظهورات), `sighting` / `sightings`, icon IconEye

Append-only record of the market (#42). Edits are for typos; a new price is a new Sighting.

| field | type | Arabic label | notes |
|---|---|---|---|
| name | TEXT, label identifier | وصف | optional short note, e.g. بوست جروب عقارات دسوق |
| property | RELATION MANY_TO_ONE → Property, SET_NULL | العقار | |
| source | SELECT, not null, default OWNER | المصدر | OWNER المالك · OTHER_OFFICE مكتب تاني · FACEBOOK_GROUP جروب فيسبوك · SIGN يافطة · OUR_DEAL صفقة لينا · REFERRAL ترشيح |
| postUrl | LINKS | رابط البوست | |
| poster | RELATION MANY_TO_ONE → Person, SET_NULL | اللي نزله | reverse on Person: `postedSightings` ظهورات نزلها |
| seenAt | DATE, not null, default now | اتشاف يوم | when it appeared; `createdAt` stays "when we recorded it" (#42 seenAt vs recordedAt) |
| price | CURRENCY | السعر | |
| priceUnit | SELECT, not null, default TOTAL | السعر لكل | TOTAL إجمالي · PER_M2 للمتر · PER_QIRAT للقيراط |
| notes | TEXT | ملاحظات | |

### Listing (عرض / العروض), `listing` / `listings`, icon IconTag

| field | type | Arabic label | notes |
|---|---|---|---|
| name | TEXT, label identifier | الاسم | |
| property | RELATION MANY_TO_ONE → Property, SET_NULL | العقار | |
| owner | RELATION MANY_TO_ONE → Person, SET_NULL | المالك | reverse on Person: `ownedListings` عروضه |
| status | SELECT, not null, default AVAILABLE | الحالة | AVAILABLE متاح · RESERVED محجوز · SOLD اتباع · WITHDRAWN اتسحب · UNCONFIRMED محتاج تأكيد |
| lastConfirmedAt | DATE_TIME, not null, default now, display RELATIVE | آخر تأكيد | |
| listedAt | DATE, not null, default now, display RELATIVE | معروض من | "months on market" is this date shown relatively (`DateDisplayFormat.RELATIVE`, FieldMetadataSettings.ts:15-19, 40-46). Not stored: a stored count goes stale every day |
| askingPrice | CURRENCY | السعر المطلوب | |
| bottomPrice | CURRENCY | أقل سعر | private to Vivia in B9 (#44) |
| priceDropPlan | TEXT | خطة تخفيض السعر | optional, free text until a real schedule exists |
| downPaymentPercent | NUMBER, `type: 'percentage'` | المقدم | a value means installments are offered |
| installmentYears | NUMBER int | سنين التقسيط | |
| negotiable | BOOLEAN, default false | قابل للتفاوض | |
| bumpFrequency | SELECT nullable | المالك بيرفع البوست | DAILY كل يوم · WEEKLY كل أسبوع · RARELY نادراً |

Not stored on Listing, with reason:

- "Other offices also listing it": derived from the Property's Sightings with `source` = OTHER_OFFICE. Storing it gives the count two owners.
- "Every price change kept with its date": app objects are audit-logged (`isAuditLogged: true`, from-object-manifest-to-universal-flat-object-metadata.util.ts:31), so each `askingPrice` edit lands in the record's timeline with its date. No PriceChange object in B5. Revisit only if a report must query price changes.

### Status as a state set

```
AVAILABLE ──(job: lastConfirmedAt older than 30 d)──▶ UNCONFIRMED
UNCONFIRMED ──(user confirms: lastConfirmedAt := now)──▶ AVAILABLE
UNCONFIRMED ──(job: older than 30 + W d)──▶ WITHDRAWN
AVAILABLE ⇄ RESERVED (user)    RESERVED ──▶ SOLD (user)
WITHDRAWN ──▶ AVAILABLE (user re-lists; lastConfirmedAt := now)
SOLD: terminal. A resale years later is a new Listing on the same Property.
```

Escalation needs no extra state: the job reads the age of `lastConfirmedAt` and picks the step (30 d unconfirm + call task; 30 + E d escalation task; 30 + W d withdraw). E and W are constants in the app, Mohamed sets them (proposal E = 7, W = 14). Twenty cannot reject a transition (event triggers run after commit), so user-made transitions are not enforced; the job only ever moves AVAILABLE → UNCONFIRMED → WITHDRAWN.

### Price per m²

Twenty has no computed field. `FieldMetadataType` has no formula type (packages/twenty-shared/src/types/FieldMetadataType.ts), and the only generated-column setting is `asExpression` on TS_VECTOR (FieldMetadataSettings.ts:65-68). Decision:

- Per Sighting: not stored in B5. Within one Property the sightings share a size, so totals compare directly in the Property's sightings list, which is the "3M → 5M" story the issue's Done-when asks for.
- Per Area: `medianPricePerM2`, written by a nightly cron logic function that reads sightings of the last 180 days with their property's `sizeM2`, normalizes each (TOTAL ÷ sizeM2, PER_M2 as is, PER_QIRAT ÷ 175, since a qirat is 175 m²), takes the median per area, and writes only areas whose value changed. Sightings with no size or no area are skipped and counted in the log.
- If a stored per-sighting value is wanted later: a `databaseEventTriggerSettings` function on `sighting.created` / `sighting.updated` with `updatedFields: ['price', 'priceUnit', 'property']`, writing only on change. The `updatedFields` filter is what stops it from re-triggering itself.

### Illegal states

Unrepresentable by construction:
- rented without a rent (`monthlyRent` is the fact);
- a proof flag that contradicts its source field (proofs are filters, not columns);
- a Sighting price with no unit (`priceUnit` not null, default TOTAL);
- a Listing with no status or no confirmation date (not null, defaults);
- a select value outside the set (Twenty validates enum values);
- "months on market" that is stale (not stored).

Representable, and surfaced instead, because Twenty's manifests have no check constraints and its UI creates records before filling them:
- Sighting or Listing with no Property: saved views "ظهورات من غير عقار" and "عروض من غير عقار" (filter `property` is empty);
- `bottomPrice` above `askingPrice`: B5 leaves it; a guard function belongs with the B9 Vivia card;
- two live Listings on one Property: not enforced. A unique index cannot express "live only": app indexes carry no where clause (from-index-manifest-to-universal-flat-index.util.ts:129), so a unique index on `listing.property` would also block re-listing after a soft delete;
- `installmentYears` without `downPaymentPercent`: allowed, harmless.

### Labels Twenty adds for us, in English

The SDK adds default fields (`id`, `name`, `createdAt`, `updatedAt`, `deletedAt`, `createdBy`, `updatedBy`, `position`, `searchVector`) and default relations (timeline, attachments, note targets, task targets) with English labels (packages/twenty-sdk/src/cli/utilities/build/manifest/utils/get-default-object-fields.ts:13-125, get-default-relation-object-fields.ts:37-67). An object that declares a field of the same name replaces the default (get-default-fields-in-object-fields.ts:16-24), and the default field id generator is exported (packages/twenty-sdk/src/sdk/define/index.ts:112). So the app can redeclare `createdAt` (تاريخ الإضافة), `updatedAt` (آخر تعديل), `createdBy` (أضافه), `name` with Arabic labels, using `generateDefaultFieldUniversalIdentifier` and the same type and default as the SDK's. This needs a prototype in U1: if sync rejects a redeclared system field, keep the English ones and log it for the Arabic UI piece.

### Indexes

At Desouk scale (hundreds to low thousands of rows) Twenty's relation join-column indexes are enough (inferred, measure in B2's baseline). One explicit index for the cron's filter: `defineIndex` on Listing `(status, lastConfirmedAt)`. Nothing else until a measured query asks for it (#41).

## 3. Arabic

- Locale is per user (`workspaceMember.locale`, packages/twenty-server/src/modules/workspace-member/standard-objects/workspace-member.workspace-entity.ts:67), not per workspace. `ar-SA` exists (packages/twenty-shared/src/translations, server catalog locales/generated/ar-SA.ts).
- Standard objects: English source labels go through lingui (`msg\`…\``, translated via `generateMessageId` and the locale's catalog) in `resolveObjectMetadataStandardOverride` (packages/twenty-server/src/engine/metadata-modules/object-metadata/utils/resolve-object-metadata-standard-override.util.ts:30-61), the same for fields (resolve-field-metadata-standard-override.util.ts).
- Custom objects and fields return the stored label as is, before any translation step (object util :26-28, field util :21-23). App objects and fields are always custom: `isCustom: true` (from-object-manifest-to-universal-flat-object-metadata.util.ts:26, from-field-manifest-to-universal-flat-field-metadata.util.ts:95). `standardOverrides.translations` is only read for non-custom metadata (:37-48).
- So the app writes Arabic directly into `labelSingular`, `labelPlural`, field `label`, option `label`, view `name` and folder `name`. A user on `ar-SA` and a user on `en` both see Arabic. That is right for this business (Arabic-only staff); real bilingual labels for custom objects do not exist in Twenty 2.9.
- Side menu: `defineNavigationMenuItem({ type: OBJECT, targetObjectUniversalIdentifier })` shows the object's `labelPlural` (postcard: packages/twenty-apps/examples/postcard/src/navigation-menu-items/post-cards.navigation-menu-item.ts). Four top-level items in this order: العروض، العقارات، الظهورات، المناطق. Each object gets a `defineView` with `key: ViewKey.INDEX` (hello-world src/views/example-view.ts:11) and Arabic column set.
- Out of B5 scope: RTL layout. The front has no RTL direction handling beyond the spreadsheet import (grep for `rtl` in packages/twenty-front/src finds only spreadsheet-import). Twenty's own tabs ("Timeline", "Tasks") are translated by lingui when the user's locale is `ar-SA`.

## 4. Units, invariants, verification

### The lever

`alameen/app/install.sh [--check]`, rerunnable, used by `up.sh`, verify's doctor, CI's integration job if any, and later by B4's first run. Steps, each derived from current state (Make Operations Idempotent):

1. Build the tarball (`twenty app:publish --private` path, or `appBuild({ tarball: true })` as in hello-world src/__tests__/app-install.integration-test.ts:10-31).
2. Read the registration's `latestAvailableVersion`; publish only if the package version is higher. Equal: skip. Lower: fail loudly (someone forgot to bump).
3. `UPDATE … SET "isPreInstalled" = true` (no-op when already true).
4. For each active or suspended workspace, read the installed version from `core.application`. If any is missing or older, run `node dist/command/command.js install-pre-installed-apps`. Otherwise skip, so a clean rerun logs no "Failed to install".
5. `--check`: exit non-zero and name the workspace when any workspace lacks the app at the package version. This is what catches the swallowed error at workspace creation.

### Units (each ends in a check; do not start the next until green)

- **U0 Skeleton and lever.** `alameen/app/` with `defineApplication` (Arabic display name عقارات الأمين), a default role, no objects. `install.sh`. CI job for the app (lint, typecheck, vitest). Check: `install.sh` on the dev stack installs on Apple and YCombinator (both seeded, packages/twenty-server/src/engine/workspace-manager/dev-seeder/core/constants/seeder-workspaces.constant.ts:21-22); second run makes no change and logs no install error; `--check` exits 0; bump version, rerun, both workspaces upgrade.
- **U1 Area + Property** with views, nav items, the four-proofs view, and the system-label prototype. Check: version bump then `install.sh`; in the UI المناطق and العقارات appear in the side menu with Arabic columns; a Property with area, finishing and the four proofs survives a reload; the four-proofs view lists it and drops it when `lift` changes to NOT_WORKING.
- **U2 Sighting** with the Person reverse field `postedSightings`. Check: on one Property, two Sightings at 3M and 5M, both visible on the Property page after reload (the issue's "price history"); the poster's Person page lists the sighting.
- **U3 Listing** with `ownedListings` on Person, the status set, the orphan views. Check: create a Listing for that Property and an owner Person; change `askingPrice`; the timeline shows the old and new price with a date.
- **U4 Area roll-up cron.** Pure `medianPricePerM2(sightings)` with vitest cases for each unit, missing size, empty area. Check: unit tests; one manual trigger (`twenty dev:function:exec`) sets the area's median and a second trigger writes nothing.
- **U5 Freshness cron.** Pure `freshnessStep(listing, now)` returning none / unconfirm / escalate / withdraw, plus the wrapper that, per stale listing, first ensures one open call Task linked to the listing and its owner (find by task target before create), then sets the status. Order matters: a crash between the two leaves a task and an AVAILABLE listing, and the next run finds the task and only sets the status. Check: vitest with a moved clock (now = lastConfirmedAt + 29 d, + 30 d, + 30 + E, + 30 + W); live run on the dev stack with a listing whose `lastConfirmedAt` was set 31 days back through the API, trigger the function, the listing reads UNCONFIRMED and exactly one task exists; trigger again, still one task.

U0 to U3 can ship as one PR (schema); U4 and U5 as a second (jobs). Each unit is one app version.

### Hard invariants (builder meets, reviewer tests)

1. `git diff $(cat .github/upstream-base) -- packages/` is empty for the B5 PRs. Core diff is zero.
2. Every active or suspended workspace has the app at the package version (`install.sh --check` exits 0).
3. Rerunning `install.sh` with nothing changed changes nothing and logs no install error.
4. A workspace created after registration gets the app with no manual step. Test: stack with `IS_MULTIWORKSPACE_ENABLED=true` (off by default, packages/twenty-server/.env.example:25), sign up a new user in the UI, then `install.sh --check`. Expensive, so a gated verify step, run once per B5 PR.
5. Workspace boundary: a Property created in Apple is not returned by a query authenticated to YCombinator, while both workspaces have the objects.
6. Every universalIdentifier in `ids.ts` is unchanged from the previous version (a vitest that snapshots the id table; a changed id is a deleted-and-recreated field with its data gone).
7. A version upgrade keeps data: a Property created at version N is intact after installing N+1.
8. All user-visible labels of the four objects (objects, fields, options, views, nav) are Arabic. A vitest walks the built manifest and fails on any label without an Arabic letter, with an explicit allow-list for the default fields if U1's prototype fails.
9. The freshness job converges: two runs equal one run (one task per stale listing, no flapping status).

### Verify skill (alameen-b2 `.claude/skills/verify/`, read-only here)

- `up.sh`: after the seed check (its step 4, alameen/dev/up.sh:98-123), call `alameen/app/install.sh`. The app folder is outside the `packages/` stamp, so app edits republish without rebuilding server or front.
- `verify.mjs --doctor`: add `install.sh --check`; a missing or old app on any workspace is a doctor failure with the fix "run alameen/app/install.sh".
- New feature file `features/listings.md` (how a user reaches it, what end state proves it), linked from `features/README.md`, which already expects one for listings.
- New steps appended to `STEPS`, all through the UI, unique names per run (`عقار تجربة <millis>`), soft-deleted at the end:
  - `open-listings`: the side menu shows العروض and العقارات; clicking العروض opens a table whose headers include الحالة and السعر المطلوب.
  - `create-property`: create a Property, set المنطقة and التشطيب, reload, values persist.
  - `add-sightings`: from the Property page add two Sightings at different prices, reload, both listed.
  - `create-listing`: create a Listing linked to the Property, status shows متاح, reload.
  - `four-proofs-view`: set the proof fields, the saved view lists the Property.
  - `workspace-boundary`: a GraphQL read with the YCombinator API key does not return the probe Property (side-effect check, not a click).
  - `cleanup-listings`: soft-delete the probe records, reload, gone.
  - `new-workspace` (only when `VERIFY_MULTIWORKSPACE=1`): sign up, see العروض in the side menu.
- The existing console-error gate applies: any GraphQL `errors` array on these pages fails the run.

## Open questions for Mohamed (do not block the build; defaults chosen)

- Which licence statuses count as the "inside the licence" proof (default: LICENSED, INSIDE_LICENCE, RECONCILED).
- Reception layout values (default: 1, 2, 3 pieces).
- Escalation and withdrawal days after unconfirmed (default: 7 and 14).
- Whether known Desouk areas should be prefilled by a post-install function (default: no; staff type them once).

## B6 room

- B6 adds Person fields (role, budget band, stage …) as `defineField` on `STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person` in the same app. No core diff.
- owner ↔ Listings and poster ↔ Sightings are born in B5, because a relation needs both sides in one manifest. B6 does not redo them.
- "Buyer interested in listings" goes through the Wish object (#38: Wish + auto-match), not a direct Person ↔ Listing relation. B6 adds Wish → Area (MANY_TO_ONE, or a junction later for several areas) and the matcher as a database-event function on `listing.created` / `sighting.created`.
- Name clash risk: if upstream later adds a Person field with one of our names, sync fails at install. Low risk; prefixing is not worth the noise now.
