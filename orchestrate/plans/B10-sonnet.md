# B10 "Make it ours": architect plan (sonnet runner)

Paths are under `/home/mohamed/Personal/alameen-b5/packages/` (`server/` = `twenty-server/src/engine/`). Read-only evidence: source reading plus SELECTs on the dev Postgres (:3332, Apple workspace). Nothing was written to the stack or repo. Items marked **SPIKE** are claims I could not prove by reading; Unit 0 proves them first.

## 0. Verdict in six lines

1. A manifest can **not** deactivate or relabel a standard object, nor hide standard fields: `defineObject` always converts to `isCustom: true, isActive: true, standardOverrides: null` (`server/core-modules/application/application-manifest/converters/from-object-manifest-to-universal-flat-object-metadata.util.ts:24-28`). It **can** add fields to a standard object (already done: `Person.ownedListings`), and own views, nav items, page layouts, roles, post-install hooks.
2. The smallest non-core way is the **metadata API called from the app's own post-install logic function** (`definePostInstallLogicFunction`, `twenty-sdk/src/sdk/define/logic-functions/define-post-install-logic-function.ts`). Twenty runs it after every manifest sync, on fresh installs (also on every new workspace, because `app.sh` flags the app pre-installed: `server/core-modules/workspace/services/workspace.service.ts:871`) and, with `shouldRunOnVersionUpgrade: true`, on each version bump (`application-install.service.ts:400`).
3. The metadata API accepts the app token if the app role carries the DATA_MODEL and LAYOUTS permission flags (`permissions.service.ts:195-222` resolves `applicationId` to the app's default role; `role-manifest permissionFlagUniversalIdentifiers`, `twenty-shared/src/application/roleManifestType.ts`; ids in `twenty-shared/src/constants/SystemPermissionFlag.ts`).
4. Standard objects accept exactly `color, description, icon, isActive, isSearchable, labelPlural, labelSingular` (`server/metadata-modules/flat-object-metadata/constants/flat-object-metadata-editable-properties.constant.ts:19-28`), standard fields `defaultValue, description, icon, isActive, label, options, settings, isUnique` (`.../flat-field-metadata/constants/flat-field-metadata-editable-properties.constant.ts:16-25`). That is enough: Opportunity off, Company relabelled, B2B fields off. Renames go to `standardOverrides`, so `nameSingular` stays `company` (API stays `companies`).
5. **"Opens on Today" cannot be done without a front change.** The landing is hard-coded: the last visited object (localStorage) else the first readable non-system object sorted by `nameSingular` (`twenty-front/src/modules/navigation/hooks/useDefaultHomePagePath.ts:35-36, 66-95`), used at `twenty-front/src/hooks/usePageChangeEffectNavigateLocation.ts:167,171`. No setting exists. See open call 1; my default keeps "core diff: none".
6. Today is a `STANDALONE_PAGE` page layout (type exists: `server/metadata-modules/page-layout/enums/page-layout-type.enum.ts`) holding `RECORD_TABLE` widgets, each pointing at a `TABLE_WIDGET` view. A `VIEW` widget is rejected by the server (`flat-page-layout-widget-type-validator.service.ts:48-52`), so RECORD_TABLE is the list widget. The repo already ships a TABLE_WIDGET view (سجل الأسعار), live in the DB.

## 1. Answers with evidence

### Q1 Offices and Opportunity

| Need | Manifest? | Route |
|---|---|---|
| Deactivate Opportunity | no | post-install: `updateOneObject{isActive:false}` (editable on standard, line above). Rows stay: deactivation is metadata only (`object-metadata.service.ts:127-160`, only command-menu items are removed, and re-created on re-enable). Dev seed has 50 rows to prove it. |
| Company -> مكتب / مكاتب, icon | no | post-install: `updateOneObject{labelSingular,labelPlural,icon}` -> stored as `standardOverrides` (`sanitize-raw-update-object-input.ts:~60-110`). Per workspace (core.objectMetadata row). |
| Hide B2B fields | no | post-install: `updateOneField{isActive:false}` on `accountOwner, address, annualRecurringRevenue, domainName, employees, idealCustomerProfile, linkedinLink, xLink, opportunities` (names from the live `core.fieldMetadata` of company). Only the label identifier (`name`) cannot be deactivated (`flat-field-metadata-validator.service.ts:~125-140`). Keep `people, attachments, noteTargets, taskTargets, timelineActivities, position, createdAt/By, updatedAt/By`. Inactive relation siblings are updated together (`compute-flat-field-to-update-and-related-flat-field-to-update.util.ts`). |
| Relabel kept standard fields | no | post-install `updateOneField{label}`: `company.name` -> اسم المكتب, `company.people` -> السماسرة, `person.company` -> المكتب. |
| Add office fields | yes | `defineField` with `objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier` (pattern: `src/fields/owned-listings-on-person.field.ts`). |

New Company fields (ids via `uid('company.<name>')`, same scheme as `src/ids.ts`): `kind` SELECT (OFFICE مكتب, DEVELOPER مطور), `area` MANY_TO_ONE -> Area with inverse `offices` ONE_TO_MANY added in `src/objects/area.object.ts`, `phones` PHONES, `facebookPage` LINKS, `blocked` BOOLEAN default false, `partner` BOOLEAN default false, `listingsSeen` NUMBER (derived, see U5).

**Reinstall/uninstall.** Same version again is refused (`application-install.service.ts:205`, APP_ALREADY_INSTALLED), so the hook runs only on a fresh install or a version bump; the existing `app.sh` rule ("bump the version") applies. The reconcile function therefore reads state first and writes only the difference (second run = zero writes). **Uninstall does not revert** standard-object edits (it removes only app-owned entities and its fields, with their data) and a failed first install is rolled back by `uninstallApplication` (line 269-275), a failed upgrade is not (the trap `app.sh` already notes). Both are acceptable; documented, not fought.

**Per workspace?** Yes. All of it is rows in `core.*` keyed by `workspaceId`. A workspace created later gets: init -> standard-app sync (`workspace-manager.service.ts:67`, standard entities, nav items and all) -> prefill (`workspace.service.ts:823-840`) -> pre-installed apps (line 871) -> our post-install. The standard sync runs only at workspace init and in the dev seeder (grep: two callers), never at upgrade, so it cannot revert our edits later. It does diff `isActive`/`standardOverrides` (`all-entity-properties-configuration-by-metadata-name.constant.ts:54,86`), so if upstream ever adds a sync-on-upgrade, `--check` is the alarm.

**`--check`** keeps it true. Single source of truth: `src/setup/standard-state.json` (objects to deactivate, relabels, fields to hide, nav owner to purge, widgets and views to drop). The reconcile TS imports it and `app.sh` reads it with `node -p`. New `check` clause, per live workspace, via psql on core tables: Opportunity `isActive=false`; company `standardOverrides` has labelPlural; each listed field inactive; zero nav items owned by the Standard app (`core.application.universalIdentifier = '20202020-64aa-4b6f-b003-9c74b97cee20'`); every manifest nav item and the Today layout present (reuse the `views_missing` pattern). The new fields are already covered by `behind()`, which counts `m.fields`. Drift fix: bump version, `app.sh` (or, without a bump, `executeOneLogicFunction` on the post-install function with a workspace key, the way `verify/SKILL.md` runs the jobs).

**Permission cost.** The app role gains DATA_MODEL and LAYOUTS (and VIEWS if the view delete needs it, SPIKE). Nightly jobs run with the same token. Accepted: first-party app, documented in the role description.

### Q2 What else touches Opportunity

- Prefill on a fresh workspace: 5 sample companies, 5 people, **5 opportunities**, 2 workflows, "My First Dashboard" (`workspace.service.ts:823-840`; fixed id `f31ecf3b-87d3-4e8a-a84b-b6f0f3f8c7e2`, `prefill-dashboards.util.ts:11`). Dev seed adds 599 companies / 50 opportunities (Apple) which are seed noise, not ours.
- Nav: OBJECT/VIEW items of an inactive object are filtered out by the front (`twenty-front/src/modules/navigation-menu-item/common/utils/filterAndSortNavigationMenuItems.ts:9-47`), so the Opportunity item vanishes by itself.
- Command menu: object's items deleted on deactivation (`object-metadata.service.ts:135-160, 902`), standard `composeEmailToOpportunity` (`standard-command-menu-item.constant.ts:984`) goes with it.
- Default views "All Opportunities" and "By Stage": stay, invisible with the object.
- Record pages: standard Company and Person layouts hold a FIELD widget titled "Opportunities" (`twenty-standard-application/utils/page-layout-config/standard-company-page-layout.config.ts:47-52`, `standard-person-page-layout.config.ts:43-52`). **A deactivated field does not hide its widget**: `FieldWidget.tsx:73` renders an empty-state placeholder. So the reconcile must delete those two widgets (`deletePageLayoutWidget`, LAYOUTS flag). I did not add a second Company layout because the front takes the first matching layout (`recordPageLayoutByObjectMetadataIdFamilySelector.ts`, `.find`) and there is no unique index per object (`page-layout.entity.ts:24`).
- Dashboards: "My First Dashboard" charts aggregate Opportunity (`compute-my-first-dashboard-widgets.util.ts:255-470`) and the standard dashboard config has `opportunitiesByOwner` (`standard-dashboard-page-layout.config.ts:40`). They would show errors/empty. Default: soft-delete that one dashboard record on a fresh install (open call 2). The Dashboards menu item stays (#81); B16 fills it.
- Relations that remain active but point at an inactive object: `company.opportunities`, `person.pointOfContactForOpportunities`, `workspaceMember.ownedOpportunities`, and morph fields `targetOpportunity` on noteTarget/taskTarget/attachment/timelineActivity (all `isActive=t` live). The first two get hidden explicitly; the rest must be proven harmless (SPIKE: create a Note/Task on an Office, open its timeline, with Opportunity off).
- Workflows: prefill-workflows has no Opportunity reference (grep). Workflow "create record" pickers list active objects only.
- Our own code: no job reads `opportunities`. The workspace GraphQL schema drops inactive objects, so any future code must not query it.

### Q3 Navigation

All nine/ten items live in the manifest as app-owned `defineNavigationMenuItem` (existing four use `type: OBJECT, targetObjectUniversalIdentifier, position`; keep their ids, change positions). Positions in steps of 10 so B6/B8 insert without renumbering:

| pos | item | source |
|---|---|---|
| 10 | اليوم | `PAGE_LAYOUT` item, `pageLayoutUniversalIdentifier` = Today layout (manifest field exists: `navigationMenuItemManifestType.ts`) |
| 20 | العقارات | existing |
| 30 | العروض | existing |
| 40 | الطلبات | B6 (omitted now) |
| 50 | الناس | OBJECT -> `STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person` |
| 60 | المكاتب | OBJECT -> `...company` |
| 70 | المعاينات | B8 (omitted; note the existing "sightings" item is **الظهورات**, not a viewing: it is not in Mohamed's list. Product call 5.) |
| 80 | الصفقات | B8 (omitted) |
| 90 | المهام | OBJECT -> `...task` |
| 100 | لوحات | OBJECT -> `...dashboard` (kept, #81) |

Standard items (Companies, People, Opportunities, Tasks, Notes, Dashboards, Workflows folder + 3 children; seen in `core.navigationMenuItem`, application "Standard") are **not** removed by the manifest; they stay beside ours. The post-install deletes every workspace-level item whose application is the Standard app (`deleteManyNavigationMenuItems`; permission is LAYOUTS via `navigation-menu-item-access.service.ts:56-70`, workspace-level only so user favourites are untouched). Run only in post-install, never on a schedule, so a user who reorders later is not reverted every night. Ours are created first by the manifest sync (post-install runs after it), so the menu is never empty. Nav labels come from object labels, so relabel Person (شخص / الناس), Task (مهمة / المهام), Dashboard (لوحة / لوحات), Note (ملاحظة / ملاحظات) in the same reconcile. Notes get no menu entry (not in the list); reachable from record tabs, search, command menu.
Dev-only Custom-app items (rocket, pet...) and the seeded "Star History" page are not on a fresh workspace and are left alone.

### Q4 Today

Twenty v2.9.0 options: `STANDALONE_PAGE` layout (renders `StandalonePageLayoutPage.tsx`, nav type PAGE_LAYOUT, link `/page-layout/<id>`), `DASHBOARD` layout (editable charts, a record of object dashboard), record index (unused in front). Widget types usable on a standalone page: RECORD_TABLE (object + `viewId`; `RecordTableWidgetRenderer.tsx` needs `objectMetadataId` + `viewId`, no record context), GRAPH (aggregate/bar/pie), STANDALONE_RICH_TEXT, IFRAME, FRONT_COMPONENT. Manifest passes the configuration through untouched (`from-page-layout-widget-manifest-to-universal-flat-page-layout-widget.util.ts`), and the RECORD_TABLE universal config names the view as `viewId: <view universalIdentifier>` (`from-universal-configuration-to-flat-page-layout-widget-configuration.util.ts:262-281`; note FIELDS uses `viewUniversalIdentifier`, RECORD_TABLE does not).

Design (the section registry is the extension point):
- `src/today/sections.ts`: `SECTIONS = [{ key, title, objectId, viewKey }]` in display order; `src/today/today.page-layout.ts` builds one GRID tab, two columns of `RECORD_TABLE` widgets (`row = floor(i/2)*8, columnSpan 6`), each widget's `viewId` = `uid('view.today.<key>')`. A later piece adds **one view file + one line in SECTIONS**. Same helper pattern as `recordPage()` in `src/page-layouts/record-page.ts`.
- Views are `ViewType.TABLE_WIDGET` (hidden from every object's view switcher: `viewsFromObjectMetadataItemFamilySelector.ts:18`, and from nav pickers `isViewDisplayableInNavigationMenu.ts:7`; precedent `سجل الأسعار`).
- Now: **calls due** only = view on Task. Needs a way to tell freshness tasks apart without matching Arabic titles (`jobs/freshness.ts` FRESHNESS_TASKS titles): add field `Task.kind` SELECT (`OWNER_RECONFIRM` now; B6/B8 add `BOOKED_CALL`, `FOLLOW_UP`, `VIEWING`) via `defineField` on the standard Task; the freshness job sets `kind` on create and on the open tasks it already reads (`listing-freshness.logic-function.ts` open-task query). View: `kind in (...)`, `status is not DONE`, due today or earlier (filter group OR of `IS_TODAY` and `IS_IN_PAST` on `dueAt`; operands in `ViewFilterOperand.ts`; SPIKE on exact value syntax), sort `dueAt` asc, columns title/dueAt/assignee.
- Empty sections: the widget keeps its title and renders no rows (`isEmptyStateHidden` is passed by the renderer). Sections whose objects do not exist are not registered (no ghost cards). If the blank card looks wrong in the screenshot, add a STANDALONE_RICH_TEXT hint per section; do not block on it.
- Later sections map directly onto #74/#48: new leads (B6 Request), viewings today (B8), listings missing items (B9 checklist), new matches (B6), booked calls and follow-ups (Task.kind views), stuck leads (B6 stage + age filter), quota/goal vs month goal (GRAPH AGGREGATE_CHART widget, B11), each one view or one widget.

**Opening on Today.** Facts: landing = `lastVisitedObjectMetadataItemId` (persisted, `lastVisitedObjectMetadataItemIdState.ts: useLocalStorage: true`) else first non-system object by `nameSingular` -> its first view. Today is a page layout, never an object, so no app-only setting can target it; sorting an object name to the front only lands on a record index, and returning users land on their last object anyway. `AppPath.Index` honours `?returnToPath=` (`usePageChangeEffectNavigateLocation.ts:~58, 165-171`), and the page id in `/page-layout/<id>` is a per-workspace uuid. So: (a) app-only deliverable = Today is the first menu item, plus a stable lookup (`getPageLayouts(pageLayoutType: STANDALONE_PAGE)` filtered by universalIdentifier) the **B4 Tauri shell** can use to open `/?returnToPath=/page-layout/<id>`; (b) literal "opens on Today in a browser" = one front-file patch to `useDefaultHomePagePath.ts`. Default: (a), and mark the issue's "opens on Today" as met by the shell (open call 1).

### Q5 #75 Dad

"Dad" is nothing in the data model today (workspace members are Twenty users: `workspaceMember` has `userEmail`; dev seed has tim@/jony.ive@/phil.schiler@apple.dev, no Dad). Task assignee is the standard relation `assignee` -> workspaceMember (`assigneeId`). Design: an **application variable** `FRESHNESS_ASSIGNEE_EMAIL` declared in `application.config.ts` (`applicationVariables`, type `twenty-shared/src/application/applicationVariablesType.ts`; non-secret, default empty), set per workspace in Settings -> Applications; Twenty injects it into the function env (`logic-function-executor.service.ts:~367-387`), so the job reads `process.env.FRESHNESS_ASSIGNEE_EMAIL`. Job: once per run, `workspaceMembers(filter: userEmail eq)`; found -> `assigneeId` on the call and escalation tasks it **creates** (and, when `kind` is first stamped, nothing else: no reassigning of human choices); empty or not found -> unassigned, one log line, never a failure. Dev seed: variable empty, tasks unassigned (verify sets it to `tim@apple.dev` for its proof). Multi-user: only the named member gets them; others never; changing the variable affects new tasks only. The job's role already reads all records; confirm workspaceMember is included (SPIKE). Backfill of open unassigned tasks: not done (open call 6).

### Q6 Arabic
All new labels, view names, widget titles, field options are Arabic strings in the manifest (existing `arabicDefaultFields`, `options()` helpers). Standard labels via overrides above. `<bdi>` for user-entered names is B3 front work: note only. UI chrome (buttons) stays English until B3; nav labels are Arabic because they come from object labels.

## 2. Data shape

Changes in the workspace (all through the app):
- `opportunity`: `isActive=false` (rows kept). `company`: label مكتب/مكاتب, icon `IconBuildingStore`; 9 fields inactive; 3 labels overridden; +7 app fields. `person`: `company` label, `pointOfContactForOpportunities` inactive, "Opportunities" widget gone. `workspaceMember.ownedOpportunities` inactive. `task`: +`kind`. `area`: +`offices`. Objects person/task/dashboard/note relabelled Arabic.
- Standard nav items deleted; app nav items (10 positions above). Standard Company INDEX view "All Companies": replaced by our app view `كل المكاتب` (`ViewKey.INDEX`, columns name, kind, area, phones, facebookPage, blocked, partner, listingsSeen, createdAt) after the standard one is deleted (SPIKE; fallback: add viewFields to the standard view through the API). New fields also reach the record-page FIELDS panel automatically (`field-metadata.service.ts:423`, `computeFlatViewFieldsFromFieldsWidgets`), the table does not get them.
- New: Today STANDALONE_PAGE layout, 1 TABLE_WIDGET view per section (now 1), role flags, post-install function, app variable.
- Fresh install only (payload `previousVersion` undefined): soft-delete prefilled sample companies and people (fixed ids from `prefill-companies.util.ts` / `prefill-people.util.ts`) and "My First Dashboard"; keep opportunities and workflows (hidden). Needs `canSoftDeleteAllObjectRecords: true` on the role (now false in `src/roles/default.role.ts`).
Stays: People (B6 fields later), Tasks, Notes, Dashboards, Workflows objects (only their menu entries go), Property/Sighting/Listing/Area untouched, all existing ids in `src/ids.ts` (the manifest snapshot test guards them).

## 3. Units, riskiest first (each ends in a check)

**U0 Spike, throwaway, not committed (0.5 day).** On a scratch copy of the app and a fresh workspace (sign up a new user; do not use Apple). Prove, in this order, each as a script with output: (1) app token + role flags reach `/metadata`: `updateOneObject` company+opportunity, `updateOneField` isActive on a standard field, `deleteNavigationMenuItem` on a Standard-owned item, `deletePageLayoutWidget` on a standard widget, `deleteView` on the standard company INDEX view; (2) the same from a **synchronous** post-install (`shouldRunSynchronously: true`) during workspace creation (any deadlock with the install's sync or app lock; fallback: asynchronous default with retryLimit 3 and accept a few seconds of English menu); (3) STANDALONE_PAGE + TABLE_WIDGET view + RECORD_TABLE widget from a manifest renders in the front with a Task filter group (screenshot); (4) deactivated Opportunity: Notes/Tasks on a Company and its timeline still work, global search, workflow editor; (5) new Company fields in the record panel; (6) `workspaceMember` readable with the app role. Exit: a short result table; any red item changes the unit it feeds, before U1 starts.
**U1 Standard-state reconcile (1 day).** `src/setup/standard-state.json`, `src/setup/reconcile.ts` (pure `plan(snapshot, state)` returning calls; thin executor over `fetch /metadata`, reads first, writes diff, returns `{changes}`), `src/logic-functions/make-it-ours.post-install.ts`, role flags, version 0.13.0. Unit tests on `plan` with fixtures: empty diff on converged snapshot, each rule, "only Standard-owned nav items". Check: on the scratch workspace, install, then `executeOneLogicFunction` again -> `changes: 0`; Opportunity gone from menu after reload.
**U2 Offices (0.5 day).** Company fields, `Area.offices`, relabels, `كل المكاتب` view, Person.company label. Check: `app.sh --check` ok; Offices page after reload shows only our columns; create an Office with every field.
**U3 Menu + Today (1 day).** nav items, Task.kind, calls-due view, sections registry, Today layout; freshness job stamps `kind`. Check: menu in exact order after reload; Today shows a due freshness task and hides a future one; running the job twice adds no duplicates.
**U4 #75 (0.25 day).** variable + job lookup + tests in `jobs/__tests__/freshness.spec.ts` (found, empty, unknown email, multi-user). Check: with the variable = tim@apple.dev a stale listing's task is assigned to him; unset, unassigned.
**U5 Office derived data (0.5 day, cuttable to a follow-up).** `listingsSeen` nightly roll-up (count Sightings whose poster belongs to the office; pattern `logic-functions/area-price-rollup.logic-function.ts`, chunked to 200) and the partner-never-blocked guard (database-event trigger on `company.updated/created`, `updatedFields: [blocked, partner]`, sets `blocked=false` when `partner`; SPIKE the event name shape). Check: set both true -> blocked is false after the job; counts match a SQL count.
**U6 Lever + verify (0.5 day).** `app.sh --check` clause above; verify steps in `.claude/skills/verify` (list below); docs line in `verify/SKILL.md`; down.sh and cleanup per traps.
Total estimate: ~3.5 builder days, ~1,200 lines (about 450 source, 350 tests, 150 `app.sh`/verify, 250 manifest and view definitions). Biggest risk is U0 (2) and (3).

## 4. Hard invariants (builder meets, reviewer tests)

1. Core diff empty: `git diff --stat develop -- . ':!packages/twenty-apps/alameen' ':!alameen' ':!.claude'` has no `twenty-server/twenty-front/twenty-shared/twenty-sdk` file.
2. Reconcile is idempotent: second run reports zero changes and issues zero write mutations; re-running `app.sh` at the same version is a no-op; a version bump re-runs it with zero changes on a converged workspace.
3. A workspace created after install converges to the same state without any manual step; checked by creating one (not by reading `--check` on the seed).
4. No data loss: Opportunity row count identical before/after on Apple (50) and on the fresh workspace (5); sample cleanup is soft delete only and only on first install, only fixed ids.
5. Existing universal identifiers unchanged (`src/__tests__/manifest.spec.ts` snapshot diff shows only additions and nav `position` changes).
6. The reconcile touches only Standard-owned nav items; user-level and Custom-owned items survive; it never reorders ours.
7. Writes are per workspace (token is workspace scoped); the workspace-boundary verify step still passes (YCombinator sees none of Apple's new data).
8. Every new string is Arabic; new Company fields carry Arabic labels and options (extend the `ARABIC` test in `manifest.spec.ts`).
9. `--check` fails (not warns) when Opportunity is active, a hidden field is active, or a Standard nav item exists; warns for a deleted shipped view and an empty `FRESHNESS_ASSIGNEE_EMAIL` on a workspace with more than one member.
10. Bulk writes in reconcile/jobs chunk to 200 (trap); no reconcile call happens from a cron.

## 5. Verify steps (state proven after reload, never client cache)

1. `app.sh` then `app.sh --check` green; the two failure modes: flip Opportunity active in SQL-free way (metadata API) -> `--check` red.
2. Playwright on Apple, signed in, **page reload before each assertion**: sidebar text equals the exact list (no Opportunities, Workflows, Companies, Notes), `/objects/opportunities` shows not-found; Offices list headers are exactly our columns (assert absence of Employees, ARR, ICP, LinkedIn, Domain, Account Owner); an Office record page has no "Opportunities" card; Person page likewise; Today opens from the menu and shows the seeded due task, not a future one.
3. DB reads: `core.objectMetadata` opportunity `isActive=f`, company `standardOverrides`, zero Standard-owned nav items, opportunity row count unchanged.
4. Fresh workspace: create user + workspace through the API sign-up path, wait for activation, then the same UI assertions plus: sample companies/dashboard soft-deleted, opportunity rows 5 kept.
5. Reinstall: bump to a throwaway patch, `app.sh`, assert zero changes in the post-install log and menu/state unchanged; revert the bump.
6. #75: set the variable on Apple, run the freshness job (`executeOneLogicFunction`, as `verify/listings.mjs`), assert assignee; clear it, assert unassigned; two runs, no duplicate tasks.
7. Partner guard and roll-up (U5): as in U5.
8. Cleanup: soft-delete probes, down.sh unless handoff stack, `rm -rf ~/.cache/alameen-tmp/*`, stop chromium.

## 6. Open product calls for Mohamed (default in bold)

1. "Opens on Today": **no core diff; Today is the first menu item and the B4 Tauri shell opens it** vs a ~10-line patch in `useDefaultHomePagePath.ts` (core file, merge cost small but nonzero). Without either, new users land on Areas (first by name) and returning users on their last object.
2. Fresh workspace sample data: **soft-delete the 5 sample companies, 5 people and "My First Dashboard" on first install; keep Opportunity rows hidden** vs keep samples (an Office list showing Airbnb, Stripe; a dashboard of broken Opportunity charts).
3. `blocked` and `partner`: **two booleans as written in #47/#48 plus a guard job** vs one select (عادي / محظور / شريك) where blocked-and-partner cannot exist (cleaner, but later issues name `blocked`).
4. Notes in the menu: **omitted** (not in your list).
5. The menu has no الظهورات but the app has Sightings (B5): **dropped from the menu** (the list says المعاينات = viewings, B8) vs keep it as a secondary item. Needs your word.
6. Dad: **variable `FRESHNESS_ASSIGNEE_EMAIL`, unset = unassigned, new tasks only, no backfill.** Tell me Dad's login email (or say "first admin") to preset it.
7. Role breadth: **DATA_MODEL + LAYOUTS (+ soft delete) on the app role** vs a separate setup-only role (Twenty has no per-function role).
8. Standard Company "All Companies" view: **deleted and replaced by ours** (fallback add columns to it).

## 7. Risks and what would change the plan
- Spike (2) fails (post-install cannot call metadata in a fresh-workspace creation): ship async, add a once-per-workspace cron guarded by `isDone` state, still no core diff.
- Spike (3) fails (RECORD_TABLE in a standalone page cannot be filtered): Today sections become GRAPH aggregate widgets plus `FIELD` table on a hidden helper object; costs a day, flag early.
- Twenty upgrade that re-syncs standard entities would silently revert U1; `--check` catches it, the reconcile is re-runnable.
- Deleting standard views/layout widgets may be blocked for Standard-owned entities (not found in the validators I read for page-layout widgets; unknown for views): fall back to hiding via view-field updates.
