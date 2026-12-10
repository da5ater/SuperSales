# B10 follow-up: a clean dev workspace (2026-12-08)

Mohamed, after the B10 click-through: "remove all of the boilerplate data it has. I don't want that. Only clean, only related and customized for my own work."

What he sees today is Twenty's dev seed: workspace Apple with ~1,200 people, ~600 companies, 50 opportunities, ~1,800 notes, demo custom objects (Pets, Survey results, Employment Histories, Pet Care Agreements, Star History), 3 dashboards, 1,004 workspace members, plus YCombinator, Empty3, Empty4. Production workspaces are already handled by B10 (Twenty's prefill samples trashed on creation).

## Shape
- The dev stack stops using Twenty's dev seed (`workspace:seed:dev` in alameen/dev/up.sh). On first run it creates ONE workspace "عقارات الأمين" through Twenty's own production sign-up and activation path (the B10 builder already did this for throwaway workspaces; reuse that), so the dev workspace is exactly what production gets: our app installed, make-it-ours applied, Twenty's samples trashed.
- Users: one owner login (e.g. mohamed@alameen.dev, password printed by up.sh, prefilled on the sign-in page like tim was) and a second member for Dad (e.g. dad@alameen.dev), so the assignee steps have two members. CALL_ASSIGNEE_EMAIL = Dad.
- Our own sample data only, clearly ours, Arabic, labelled عينة: a couple of Areas in Desouk, properties, listings, sightings, one or two offices (one شريك, one عادي), a call task due today. A small seed script (idempotent, deterministic ids) owned by alameen/dev, written through the API, not SQL.
- The workspace-boundary verify step needs a second workspace: a second clean workspace made the same way (e.g. "مساحة اختبار"), never shown to Mohamed, or the step reworked. Builder's call; say which.
- No Twenty core change. Twenty's standard objects (Notes, Workflows, Dashboards, Tasks…) stay as system objects; the menu already hides what we don't use.
- Twenty's trash: samples sit in trash on the new workspace. Emptying it permanently is optional; if done, only for Twenty's fixed prefill ids, in the dev seed script only.

## Moves with it
- verify (verify.mjs, listings.mjs, make-it-ours.mjs, api.mjs, loads.mjs, jobs-at-scale.mjs, SKILL.md, features/*.md): new login, no Apple/YCombinator/tim/jony/seed-count assumptions.
- alameen/dev: up.sh (first-run path and its completeness check), app.sh (registration workspace), lib.sh, backup.sh, workspace-key.sh, baseline.sh if it names Apple.
- The handoff pages (handoffs/b10.html) get new ids after the switch; the main session redoes them.
- The switch needs a one-time `down.sh --wipe` and `up.sh`. Dev data only; no real data exists yet.

## Checks
- After wipe + up.sh: one workspace (plus the hidden test one if chosen), zero rows in Pets/Survey results/etc. (those objects don't exist), people/companies/opportunities = only our عينة rows, members = 2.
- up.sh run twice: second run changes nothing. Seed script run twice: no duplicates.
- Full verify passes; each changed step broken once on purpose.
- Memory: the build after wipe takes ~8 min; keep ≥2.5 GB free.
