# Make it ours

A workspace with the `alameen` app reads as Al-Amin's own tool. The app's post-install function
`make-it-ours` (`src/logic-functions/make-it-ours.post-install.ts`) changes Twenty's own metadata after
every install and upgrade, to the state in `src/make-it-ours/state.ts`. It writes only what differs, so a
second run writes nothing. Steps live in `make-it-ours.mjs`.

## Sub-features

- `menu` the workspace menu, top to bottom: اليوم، الأحداث، العقارات، العروض، التسويق، الطلبات، الناس، المكالمات، المكاتب، الترشيحات، المعاينات، الصفقات، المهام، المناطق، الظهورات، السوق، الفلوس، القمع، Dashboards. Twenty's own items for Companies, People, Opportunities, Tasks, Notes, Dashboards and the Workflows folder are gone; the app's items replace the ones kept. A person's own favourites are never touched.
- `no-opportunities` Opportunity is inactive. Its rows stay (Twenty's six sample opportunities sit in the trash, not destroyed). Its cards on the Company and Person record pages are gone. Its URL `/objects/opportunities` still renders if typed: Twenty serves an inactive object.
- `offices` Company reads مكتب / المكاتب. Its sales fields (domain, address, employees, LinkedIn, X, ARR, ICP) and the Opportunity relations are inactive. The menu opens the app's view المكاتب with النوع (مكتب or مطور)، المنطقة، العلاقة (عادي, شريك, محظور; عادي by default)، التليفونات، صفحة الفيسبوك، ظهورات شفناها، السماسرة. A record page has the app's المكتب tab.
- `today` the standalone page اليوم (`/page/<id>`; the B4 shell opens it at start). Its one widget, القرارات (features/decisions.md), lists open owner calls (Task.taskKind OWNER_CALL or OWNER_ESCALATION) due today or earlier among every module's decisions, ranked.
- `call-assignee` the freshness job assigns its call tasks per the app variable `CALL_ASSIGNEE_EMAIL` (Settings, Applications, عقارات الأمين): the member with that email; unset, the only member when there is one, else nobody. It fills an empty assignee only, at creation or on a later run (a cleared assignee comes back on the next daily run), never moving a task someone was given.
- `samples` on a workspace created after the app (production; the dev workspaces get the app a minute after their sign-up, well inside the hour), make-it-ours moves Twenty's sample companies, people, opportunities and My First Dashboard to the trash. Only Twenty's fixed prefill ids, only rows still made and last updated by SYSTEM and under an hour old; it tries on every run, so a failed removal is retried, and `app.sh --check` warns about samples still live. Records of Twenty's dev seed (not used by this stack any more) are never a prefill id, so they would stay.
- `sample-workflow` `alameen/dev/app.sh` trashes Twenty's workflow "Create company when adding a new person" (fixed id, still made and last updated by SYSTEM), which turns it off; the app role has no WORKFLOWS flag. Twenty's dev seed writes the same workflow, so a workspace made by that seed loses its copy too.

## How to get to it (user POV)

- Sign in: the menu above. Click اليوم for the calls due; المكاتب for the offices; open an office for its المكتب tab.
- Set who gets the calls: Settings, Applications, عقارات الأمين, CALL_ASSIGNEE_EMAIL.

## Driving it with verify.mjs

Preconditions: `verify.mjs --doctor` exits 0. Its `app.sh --check` also fails when Twenty's metadata drifted from `state.ts` (make-it-ours run as a dry run per workspace); `app.sh` fixes the drift.

- **Menu.** `sidebar-order`: after a reload the sidebar starts with the nine items above, in order, and has none of Twenty's removed items.
- **Opportunity.** `no-opportunities`: the metadata API reads Opportunity inactive, GraphQL still answers for it and counts the sample opportunities in the trash, and an office record page after a reload shows العلاقة and none of Employees, Domain, ARR, Opportunities, Account Owner.
- **Offices.** `offices-fields`: the menu's المكاتب view after a reload shows our eight columns and none of Twenty's sales ones. A probe office made through the API as مطور and شريك shows both on its page after a reload.
- **Today.** `queue-calls-due`: sets CALL_ASSIGNEE_EMAIL to dad@alameen.dev (the dev workspace's own value), makes a listing last confirmed 31 days ago and a call task due tomorrow, runs listing-freshness, opens اليوم from the menu and reloads: the listing's call task is a row of القرارات, tomorrow's is not.
- **Assignee.** `call-assignee`: GraphQL reads the call task assigned to dad@alameen.dev. Its assignee cleared, a job run gives it back to Dad; reassigned to mohamed@alameen.dev, the next run leaves it with Mohamed. Then CALL_ASSIGNEE_EMAIL goes back to its value before `queue-calls-due` and is read back (a failed run's cleanup does the same).
- **Converges.** `hook-second-run`: make-it-ours runs twice on عقارات الأمين; the second run's summary has no metadata write and no sample removed.
- **Cleanup.** `cleanup-make-it-ours`: soft-deletes the probes; اليوم after a reload, once it shows as many rows as the server has calls due, no longer shows the call task.

## Gotchas

- An app cannot write Twenty's views. Twenty's own "All المكاتب" view (reached from the Opened list or the view picker) still shows Created by, Account Owner and Creation date.
- Account Owner stays active: Twenty refuses to update a field whose other side is a non-nullable relation with a null default (`workspaceMember.accountOwnerForCompanies`). The office page hides it by removing Twenty's fields card.
- A sample restored from the trash keeps updatedBy SYSTEM, so the hour limit is what keeps a later reinstall from trashing it again.
- Uninstalling the app does not undo make-it-ours: labels, inactive fields and objects, removed cards and menu items stay as they are.
