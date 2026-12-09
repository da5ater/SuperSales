# alameen

The Al-Amin Twenty app: the Desouk real-estate objects (Property, Sighting, Listing, Area) and the leads
(Wish, WishArea, Match, buyer and seller stages on Person) with Arabic labels, built with `twenty-sdk` so Twenty's core stays untouched. A standalone yarn project, not part of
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

## Leads and matches

Person gets buyer and seller stages, source, seriousness, follow-up date, lost reason and a seller's asking
price (shown on the العميل tab, since Twenty's own fields card leaves app fields out). The kanban views
المشترين and البايعين on People group by stage. A Wish (طلب) has its areas as WishArea rows: a plain
one-to-many, because Twenty 2.9 cannot install a junction setting together with its new junction object.

`src/jobs/match.ts` holds the rules (pure, tested in `match.spec.ts`); `src/jobs/match-run.ts` reads and
writes. match-recent (every 5 minutes) handles what changed in the last 15 minutes; match-nightly (03:45)
runs everything. Each Match id is `uid('match.<wish>.<offer>')`, so a pair is matched once, ever: a trashed
Match is never recreated. One run creates at most 1,000 Matches (`MAX_NEW_MATCHES`).

Why a cron and not a database-event trigger: a burst of 200 new listings started 200 node processes in the
worker (local driver, 20 at a time), adding about 720 MB to the worker's memory (measured twice, B6a). The
plan's limit was 600 MB. The trigger itself worked and lost no event.

No indexes on the new Person fields: Twenty 2.9 refuses an index on a field another app owns. Measured at
10,000 people, the board and follow-up filters take 0.9 ms and 2.4 ms in Postgres without one.
