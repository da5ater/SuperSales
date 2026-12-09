# alameen

The Al-Amin Twenty app: the Desouk real-estate objects (Property, Sighting, Listing, Area) with Arabic
labels, built with `twenty-sdk` so Twenty's core stays untouched. A standalone yarn project, not part of
the root workspaces.

- Ship a change: bump `version` in `package.json`, then run `alameen/dev/app.sh` from the repo root. It
  builds, publishes the new version, flags the app pre-installed (new workspaces get it on creation) and
  installs it on every workspace still on an older version. `alameen/dev/app.sh --check` only reports.
- Never change a key passed to `uid()` in `src/ids.ts`, and never rename or remove a field in one version
  (add, migrate, then drop in a later version). `yarn test` snapshots every id and fails on a change.
- Checks: `yarn lint`, `yarn typecheck`, `yarn test` (CI job `alameen-app`).

## Make it ours

`src/logic-functions/make-it-ours.post-install.ts` runs after every install and upgrade and brings Twenty's
own metadata to `src/make-it-ours/state.ts`: Opportunity off (rows kept), Company shown as مكتب/المكاتب
with its sales fields off, Arabic labels for People and Tasks, Twenty's Opportunity and fields cards off the
record pages, and Twenty's menu items replaced by the app's (`src/navigation-menu-items`). It reads first
and writes only the difference. Every run also trashes Twenty's untouched sample records under an hour old
(`src/make-it-ours/prefill.ts`), so a removal that failed is retried; `alameen/dev/app.sh --check` warns
about samples still live. `app.sh` trashes Twenty's sample workflow "Create company when adding a new
person" with a workspace API key (only while Twenty made and last changed it). Twenty's dev seed writes that
same workflow id, so a workspace made by that seed has its copy trashed too: accepted. The dev stack no
longer uses that seed: `alameen/dev/up.sh` makes the workspace عقارات الأمين through Twenty's sign-up, the
way production gets one, and `alameen/dev/seed.mjs` adds our small Arabic sample.
`alameen/dev/app.sh --check` (read-only, makes no API key) runs make-it-ours as a dry run to report drift;
`app.sh` fixes drift. Uninstalling the app does not undo any of it.

- The اليوم page is the page layout `pageLayout.today` (`/page/<id>`, the id differs per workspace). A new
  section is one view file plus one entry in `src/today/sections.ts`.
- `CALL_ASSIGNEE_EMAIL` (app variable, set per workspace in Settings, Applications) names who gets the
  freshness call tasks; an upgrade keeps the value set there. A call task whose assignee someone cleared
  gets it again on the job's next daily run (06:00).
- The app role (`src/roles/default.role.ts`) has DATA_MODEL (object and field updates) and LAYOUTS
  (record-page cards and workspace menu items), plus soft delete on Company, Person, Opportunity and
  Dashboard for the sample records. No WORKFLOWS, no destroy, and not canUpdateAllSettings.
