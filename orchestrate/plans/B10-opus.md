# B10 "Make it ours": plan (opus runner)

Goal: a fresh workspace with the `alameen` app installed reads as Al-Amin's own tool. Opportunity is gone, Company is shown as Offices (المكاتب) with only our fields, the menu is in Mohamed's order, there is a Today (اليوم) page, and Dashboards stay. No Twenty core file changes.

Short answer: the manifest covers about half of this (new fields, views, the Today page, our menu items). Deactivating Opportunity, relabelling Company/Person, hiding standard fields and moving or removing *standard* menu items cannot be done in a manifest. A **post-install logic function** in the app can do all of it through Twenty's own metadata API with the app token. It runs on every install and upgrade, on every workspace, including ones created later. "Opens on Today" **cannot** be done without a core change (see Q4). That is the main product call.

Evidence paths are relative to `/home/mohamed/Personal/alameen-b5/packages/`. Running-stack facts come from read-only SQL against the dev DB (`BEGIN READ ONLY`).

## Answers

**Q1. Can the manifest deactivate, relabel, hide and add?**
- Add fields to Company: **yes**. `defineField` with `objectUniversalIdentifier` = a standard object already works (B5 `src/fields/owned-listings-on-person.field.ts`). Field type `twenty-shared/src/application/fieldManifestType.ts:24-47`.
- Deactivate or relabel a standard object, or hide a standard field: **no**. `ObjectManifest` has no `isActive` or override (`twenty-shared/src/application/objectManifestType.ts:4-14`). Its uid would collide with the Standard app's object, and the app sync only owns its own app's entities.
- The metadata API **can** do it. For a standard object, `updateOneObject` accepts `isActive`, `labelSingular`, `labelPlural`, `icon` and `description` (`twenty-server/src/engine/metadata-modules/flat-object-metadata/constants/flat-object-metadata-editable-properties.constant.ts:17-25`). Labels go into `standardOverrides`, so the original labels survive (`.../flat-object-metadata/utils/sanitize-raw-update-object-input.ts`; `object-metadata/constants/object-metadata-standard-overrides-properties.constant.ts`). A plain override wins in every locale (`object-metadata/utils/resolve-object-metadata-standard-override.util.ts:38-53`). The validator allows `isActive` and `standardOverrides` on standard objects and forbids deleting them (`workspace-manager/workspace-migration/workspace-migration-builder/validators/services/flat-object-metadata-validator.service.ts:63-75,159-163`). Standard fields accept `isActive` and `label` (`flat-field-metadata/constants/flat-field-metadata-editable-properties.constant.ts:16-25`).
- Who may call it: `updateOneObject` needs DATA_MODEL (`object-metadata/object-metadata.resolver.ts:173-175`). An app token is checked against the app's default role (`engine/metadata-modules/permissions/permissions.service.ts:196-229`), and `canUpdateAllSettings` passes every settings flag (`:240-251`). The app role manifest exposes `canUpdateAllSettings` (`twenty-shared/src/application/roleManifestType.ts:19-35`). The executor hands every logic function a token for its own app and workspace (`core-modules/logic-function/logic-function-executor/logic-function-executor.service.ts:313-339`). The JWT strategy puts `application` on the request (`core-modules/auth/strategies/jwt.auth.strategy.ts:~363-395`).
- When it runs: `postInstallLogicFunction` with `shouldRunOnVersionUpgrade` and `shouldRunSynchronously` (`core-modules/application/application-install/application-install.service.ts:250-257,373-463`). It runs after the manifest sync, so our fields already exist. Synchronous mode makes a failure fail the install and show in `app-install.log`. On a first install, a failure uninstalls the app (`:268-273`), so the hook must be defensive.
- Per workspace: yes. Every call carries its workspace's token. A new workspace gets the hook because pre-installed apps install at activation, after prefill (`core-modules/workspace/services/workspace.service.ts:~823-871`).
- Reinstall and uninstall: a version upgrade reruns the hook, which re-asserts the state and heals drift. Uninstall does **not** revert overrides or `isActive`, because those live on Standard-owned rows. Uninstall **does** delete our app-owned Company fields and their data (normal Twenty app behaviour).
- Standard-app resync: the full resync runs only at workspace creation and in the dev seed (`workspace-manager/twenty-standard-application/services/twenty-standard-application.service.ts:25`, callers `workspace-manager.service.ts:67`, `dev-seeder`). Upgrade commands are targeted. `isActive` is a compared property (`flat-entity/constant/all-entity-properties-configuration-by-metadata-name.constant.ts:169`), so a future Twenty merge could flip it back. `--check` catches that.
- Lever alternative (rejected): `app.sh` could call the metadata API with `workspace-key.sh`. A workspace created by sign-up would then lack the state until someone runs the lever. The hook carries the state with the app. `--check` keeps it true (see Units).

**Q2. What references Opportunity?** (Apple dev DB, read-only)
- Relations into it: `company.opportunities`, `person.pointOfContactForOpportunities`, `workspaceMember.ownedOpportunities`, plus the morphs `taskTarget/noteTarget/attachment/timelineActivity.targetOpportunity`.
- Data: 50 seeded opportunities in Apple. A fresh production-style workspace prefills opportunities (`workspace-manager/standard-objects-prefill-data/utils/prefill-opportunities.util.ts`). Deactivating keeps the table and the rows.
- Views: the standard "All" view and "By Stage" kanban. They go unreachable with the object.
- Menu: the item is filtered out automatically for an inactive object (`twenty-front/src/modules/navigation-menu-item/common/utils/filterAndSortNavigationMenuItems.ts:12-33`).
- Command menu: per-object items are deleted when the object is deactivated (`object-metadata/object-metadata.service.ts:140-148,248-252`).
- Dashboards: the prefilled "My First Dashboard" has charts on Opportunity (`twenty-standard-application/utils/page-layout-widget/compute-my-first-dashboard-widgets.util.ts:255-330`). After deactivation these are **unknown**, possibly broken widgets. Prototype in U1.
- Record pages: Company and Person pages keep relation widgets for the still-active relation fields. Front field lists filter only on the field's own `isActive` (`twenty-front/src/modules/object-metadata/utils/isActiveFieldMetadataItem.ts:14`). Plan: the hook also deactivates the three relation fields above. Whether one side of a relation can be deactivated alone is **unknown** and is prototyped in U1.
- Prefilled workflows: they do not touch Opportunity. "Create company when adding a new person" is ACTIVE and runs on `person.upserted`. It would create an *Office* from any person with a business email (`prefill-workflows.util.ts:17-22,113-116,~345-410`). It exists only on production-created workspaces, not the dev seed. Default: the hook deactivates its fixed version `0f276d7e-a950-41ab-ad98-35e80753dc58` (`workflow-trigger.resolver.ts:59`).

**Q3. Navigation.**
- Today in Apple and YCombinator: app items listing -4, property -3, sighting -2, area -1. Standard items: company 0, person 1, opportunity 2, task 3, note 4, dashboard 5, Workflows folder 6. The folder holds workflow, workflowRun and workflowVersion. Positions are `double precision`.
- Standard item uids are fixed across workspaces: company `20202020-b001-…0001`, dashboard `…b002…`, note `…b003…`, person `…b005…`, task `…b006…`, Workflows folder `…b007…`.
- The app cannot own or edit standard items in its manifest. The metadata API lets any caller with the LAYOUTS flag update or delete workspace-level items (`navigation-menu-item/services/navigation-menu-item-access.service.ts:22-101`; resolver `:107-170`). Deleting a folder deletes its children (`navigation-menu-item.service.ts:~568-575`).
- Target order (app = manifest, hook = metadata API):

| pos | item | owner |
|---|---|---|
| -100 | اليوم (PAGE_LAYOUT) | app |
| -90 | العقارات (property) | app, was -3 |
| -80 | العروض (listing) | app, was -4 |
| -70 | الطلبات | reserved for B6 |
| -60 | الناس (standard person) | hook moves |
| -50 | المكاتب (VIEW → app view on Company) | app |
| -40 / -30 | المعاينات / الصفقات | reserved for B6/B8 |
| -20 | المهام (standard task) | hook moves |
| -12 / -11 | المناطق / الظهورات | app (product call) |
| -5 | Dashboards (standard) | hook moves |
| deleted | standard Company, Notes, Workflows folder (+3 children) | hook |
| left | standard Opportunity row | hidden by inactive filter |

- Why Offices is a VIEW item: an OBJECT item opens the first INDEX view (`.../display/object/utils/getObjectNavigationMenuItemComputedLink.ts:19-27`). Company already has the standard INDEX view and the view validator has no uniqueness rule, so a second INDEX view would be ambiguous. Our own `view.offices` (name "المكاتب", our columns) plus a VIEW item avoids that. Its label is the view name (`display/utils/getNavigationMenuItemLabel.ts:22`).
- Dev seed only: the custom-app items (rocket, pet, …) and "Star History" stay at the end. They do not exist in a production workspace.

**Q4. Today page.**
- What v2.9 offers: page layout type `STANDALONE_PAGE` (`page-layout/enums/page-layout-type.enum.ts:5`), routed at `/page/:pageLayoutId` (`twenty-shared/src/types/AppPath.ts:26`; `twenty-front/src/pages/page-layout/StandalonePageLayoutPage.tsx`), and opened from a `PAGE_LAYOUT` menu item. The dev seed already ships one ("Star History", `dev-seeder/core/utils/get-navigation-menu-item-data-seeds.util.ts:30-55`).
- Widgets: `RECORD_TABLE` widgets show a view's rows. Its config `{configurationType:'RECORD_TABLE', viewId}` takes a view *universal* id in the manifest (`flat-page-layout-widget/utils/from-page-layout-widget-configuration-to-universal-configuration.util.ts:281-305`), rendered by `twenty-front/src/modules/page-layout/widgets/record-table/components/RecordTableWidgetRenderer.tsx`. No feature flag gates it.
- Shape: `today.page-layout.ts` = one STANDALONE_PAGE "اليوم", one CANVAS tab, built from a `SECTIONS` array of `{key, title, viewUid, objectUid}`. Each section is one RECORD_TABLE widget stacked vertically. A later piece adds a section by adding one view file and one array entry. Section views use `visibility: UNLISTED` so they stay out of the object's view picker (prototype U4).
- Section now: **مكالمات مستحقة**, a view on Task where `taskKind ∈ {OWNER_CALL, OWNER_ESCALATION}`, status ∈ {TODO, IN_PROGRESS}, dueAt today or past, sorted dueAt ascending.
- Sections later: new leads (B6), viewings today (B6/B8), listings missing items (#44), new matches (B9), booked calls and follow-ups, stuck leads, quota vs goal (#74, B6/B8/B11). Not shipped now. An empty placeholder widget invites noise.
- Empty state: the renderer passes `isEmptyStateHidden`, so an empty section is a titled card with headers and no rows. Its title says what will appear there. Screenshot it in U4. If it reads badly, put a one-line STANDALONE_RICH_TEXT under the title ("لا مكالمات مستحقة اليوم" style text cannot react to data, so prefer the title alone).
- A new field `taskKind` (SELECT) on Task, owned by the app, gives Today sections and jobs a structural marker instead of matching on title prefix (`listing-freshness.logic-function.ts` uses `title startsWith` + `createdBy APPLICATION`). The job sets it on create and backfills null-kind freshness tasks it already recognises.
- **Opening on Today: not possible without core.** The landing path is always an object index: the last-visited object from localStorage, else the first readable object by `nameSingular` (`twenty-front/src/modules/navigation/hooks/useDefaultHomePagePath.ts:29-38,72-129`; used at `src/hooks/usePageChangeEffectNavigateLocation.ts:152-171`). Today a fresh sign-in lands on **Areas** ("area" sorts first). No workspace setting exists (grep for landing/home settings: none).
- Options:
  - (a) A ~15-line front patch in `useDefaultHomePagePath`: if the lowest workspace menu item is a PAGE_LAYOUT, go to `/page/<id>`. This is a core diff.
  - (b) **Default:** no core diff. Today is first in the menu, and the B4 Tauri shell opens `/page/<todayId>` at start (it resolves the id with one metadata read). Dad only uses the shell.
  - B10's "opens on Today" then lands with B4. Mohamed decides.

**Q5 (#75). Freshness tasks go to Dad.**
- "Dad" is a workspace member (a user). Task has `assignee → workspaceMember`. The Apple seed has 1004 members. No member is Dad, and the 78 app tasks are all unassigned (DB).
- Shape: a non-secret app variable `CALL_ASSIGNEE_EMAIL` (`twenty-shared/src/application/applicationVariablesType.ts`). Each workspace edits it in Settings → Apps. It reaches the function as `process.env.CALL_ASSIGNEE_EMAIL` (`logic-function-executor.service.ts:326-339`). An upgrade never overwrites a value a user set (`value: toCompare false`, `all-entity-properties-configuration-by-metadata-name.constant.ts:1614`).
- Job rule:
  - If the variable is set and matches exactly one member's `userEmail` (case-insensitive), that member is the assignee.
  - Else, if the workspace has exactly one member, that member is the assignee (Dad's single-user desktop works with zero setup).
  - Else, the task is left unassigned and the summary logs `assignee: "unset"`.
  - The job sets the assignee on create. On each run it assigns open freshness tasks whose `assigneeId` is null, behind the guard `assigneeId: { is: NULL }`. It never overwrites an assignee a person chose. Both call and escalation tasks go to the same member.
- Dev seed: unassigned until the variable is set. The verify step sets it to `tim@apple.dev` and resets it at the end.

**Q6. Arabic.** All new labels are Arabic.
- Object overrides: Company مكتب/المكاتب; Person شخص/الناس (ar-SA leaves "People" untranslated, `core-modules/i18n/locales/ar-SA.po:5371`); Task مهمة/المهام.
- Field labels: `person.company` gets the label "المكتب".
- `<bdi>` around user-entered names is B3 front work. Not here.

## Data shape

- **Company (standard, relabelled مكتب / المكاتب, icon IconBuildingStore).**
  - App adds:
    - `officeType` SELECT: OFFICE مكتب, DEVELOPER مطور
    - `area` → Area, MANY_TO_ONE, with the inverse `Area.offices` ONE_TO_MANY
    - `phones` PHONES
    - `facebookPage` LINKS
    - `relationship` SELECT: NONE عادي (default), PARTNER شريك, BLOCKED محظور
    - `listingsSeen` NUMBER, filled nightly by the market job: count of sightings whose poster's company is this office
  - `relationship` replaces two booleans. "A partner is never blocked" becomes impossible to violate, with no trigger to keep it true. Product call 3.
  - Hook deactivates the standard fields (by `STANDARD_OBJECTS.company.fields.*` uid): employees, annualRecurringRevenue, idealCustomerProfile, linkedinLink, xLink, domainName, address, accountOwner, opportunities.
  - Kept: name, people (agents), attachments, notes and tasks targets, timeline.
  - Dev-seed custom fields (tagline, workPolicy, …) stay visible. They exist only in the dev seed.
- **Opportunity:** isActive=false. Rows kept. `person.pointOfContactForOpportunities` and `workspaceMember.ownedOpportunities` deactivated.
- **Person:** overrides شخص/الناس; `company` field label المكتب. Nothing else (B6).
- **Task:** overrides مهمة/المهام. App field `taskKind` SELECT (OWNER_CALL, OWNER_ESCALATION; B6/B8/B11 add values).
- **Views (app):** `view.offices` on Company (name, officeType, area, phones, facebookPage, relationship, listingsSeen, people). `view.today.callsDue` on Task (UNLISTED).
- **Page layout (app):** `pageLayout.today`, STANDALONE_PAGE.
- **App role:** add `canUpdateAllSettings: true`. This is needed for DATA_MODEL and LAYOUTS. It is a trade-off: the app's functions can change settings, but they are all our own code.
- **App variable:** `CALL_ASSIGNEE_EMAIL`.
- **Hook:** `src/logic-functions/make-it-ours.post-install.ts`. It reads the current state over `/metadata` and `/graphql`, applies only the differences, and returns `{written:{…}}` counts. Each step is skipped when its target is missing, for example no prefilled workflow in the dev seed. It never deletes records.
- **Version:** 0.12.2 → 0.13.0.
- **Not changed:** any file under `twenty-server`, `twenty-front`, `twenty-shared` or `twenty-sdk`.

## Units (riskiest first; each ends in a check)

1. **Hook spike.** Build `make-it-ours` with three steps only: deactivate Opportunity and its 3 relation fields, override Company labels, set the role flag. Install on Apple and YCombinator with `app.sh`.
   - Check: SQL shows `opportunity.isActive=false`, the Company `standardOverrides` labels, and 50 opportunity rows still there.
   - Check: `verify.mjs` stays green, because any console or GraphQL error fails it. Also open a Company and a Person record page and My First Dashboard and screenshot them.
   - Settles: the app token on `/metadata`, synchronous hook behaviour, deactivating one side of a relation, and dashboard widgets on an inactive object.
   - If relation deactivation is refused: leave the relation fields active and hide their widgets through our page-layout tab instead.
2. **Offices fields, view and hidden fields** (manifest + hook step).
   - Check: Company index via the المكاتب item shows exactly our columns. The record page shows our fields and none of the hidden ones. Save an office with relationship=PARTNER, reload, and it is still there.
3. **Navigation** (manifest positions, Today item, hook moves and deletes).
   - Check: SQL lists workspace-level items ordered by position, and the prefix equals the table above. The UI sidebar text, read after reload, matches the same order. No Workflows, Companies, Opportunities or Notes.
4. **Today page + `taskKind` + calls-due view; job sets and backfills kind.**
   - Check: run `listing-freshness` on a stale probe listing, reload `/page/<id>`, and its call task row appears. Screenshot the empty state too.
5. **#75 assignee** (variable + job + unit tests in `jobs/__tests__/freshness.spec.ts` for match, single member, ambiguous, and never overwrite).
   - Check: with the variable set to tim@apple.dev, the new task's assigneeId is Tim (GraphQL read). A task reassigned to Jony stays Jony after a rerun.
6. **Lever + idempotence + new workspace.**
   - `app.sh --check` gains a per-workspace `drift()`: Opportunity inactive, Company/Person/Task overrides, hidden standard fields inactive, nav prefix order, no standard company/note/workflow-folder item. Each failure prints `DRIFT … fix: bump version and run app.sh`.
   - Check: run the hook twice and the second summary is all zero writes. Sign up a new workspace in dev: `--check` covers it and its sidebar matches. Bump the version, reinstall, and nothing changes.
7. **listingsSeen fill** in `jobs/market.ts`. Cheap, and it can slip to B9 if the unit runs over.
   - Check: a probe sighting by a probe agent of a probe office raises the count by 1 after the job.

## Invariants (builder meets, reviewer tests)

- `git diff --stat develop -- packages/twenty-server packages/twenty-front packages/twenty-shared packages/twenty-sdk` is empty.
- Opportunity, company and person row counts are unchanged by install, reinstall and the hook. The hook makes no record deletes, only metadata and menu changes plus one workflow deactivation.
- The hook is idempotent: a second run writes 0. A crash midway converges on the next upgrade, because every step reads state first.
- The same end state holds on every live workspace and on a workspace created after the install (pre-installed path).
- The hook fails loudly in `app-install.log` and never half-applies silently. `--check` reports drift per workspace.
- The assignee is only written where it is null. It never crosses workspaces (token scoped, `api.ts:1-2`).
- Uninstall leaves Opportunity inactive and the labels overridden. This is documented in the app README, not hidden.

## Verify steps (state proven after reload)

Add `.claude/skills/verify/make-it-ours.mjs` with these steps:
- `sidebar-order`: read sidebar item texts after `page.reload()` and compare to the expected list.
- `no-opportunities`: `/objects/opportunities` → NotFound, and the command menu search "Opportunit" returns no object.
- `offices-fields`: open the المكاتب view, check the column headers, create an office, reload, check the row.
- `today-calls-due`: run the job via `executeOneLogicFunction`, reload `/page/<id>`, find the probe task.
- `call-assignee`: GraphQL read of `assignee.userEmail`.
- `cleanup-make-it-ours`: soft-delete the probes and reset the variable.

Doctor (`--doctor`) inherits the new `--check` drift. Feature note in `features/make-it-ours.md`.

## Size

About 700-900 lines in total:
- manifest files: about 12 small files
- hook: about 200 lines
- job changes: about 60 lines + 80 test lines
- `app.sh --check` drift: about 60 lines
- verify steps: about 200 lines
- README and feature notes

1 builder, about 1.5 days, with U1 as the risk gate.

## Open product calls for Mohamed (default in bold)

1. Opening on Today needs a core change. **Default: no core diff now. The B4 shell opens Today, and the browser opens the last-visited object.** The alternative is the ~15-line front patch.
2. Areas and Sightings are not in your menu list. **Default: keep them after المهام.**
3. **Default: one `relationship` field (عادي / شريك / محظور)** instead of separate `blocked` and `partner` booleans.
4. Notes are not in the menu list. **Default: Notes leave the menu.** They stay on record pages.
5. Prefilled sample data in a production-created workspace (Airbnb/Google "offices", sample people, 50-ish opportunities, My First Dashboard). **Default: leave records alone. You delete the samples once by hand, and B16 replaces My First Dashboard.**
6. Prefilled workflows. **Default: deactivate "Create company when adding a new person"**, because it would invent Offices from people's emails. Keep Quick Lead.
7. Who Dad is. **Default: the app variable `CALL_ASSIGNEE_EMAIL`, falling back to the only member.**
8. **Default: the app role gets `canUpdateAllSettings`** so the hook can do this.
