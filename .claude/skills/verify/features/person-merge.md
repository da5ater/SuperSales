# One person per phone (B6, #64)

The same customer typed in twice (010 9999 0071 on one record, +20 1099990071 on another) becomes one person. Two
jobs do it: `person-merge-recent` every five minutes (minute 3, 8, 13, …) for people changed in the last 15 minutes
and whoever shares a phone with them, and `person-merge-nightly` at 03:07 for everyone. A phone is compared as a
key (`+20` and the national number; Arabic-Indic digits, spaces, a leading 0, 00 or + all read the same), over the
primary and every additional phone. A phone that is not a plausible number never merges, and more than five people
on one phone (a shared office line) is reported in the run's summary, not merged.

The oldest person stays (the keeper). It takes what it lacks from the others: an empty field is filled from the
oldest duplicate that has it, phones, emails, lists and links are unioned. A value that differs stays the keeper's
and is written in a Note on the keeper (اتدمج: <name>) with the duplicate's value, and in the merge event in
الأحداث. Every Call, Task, Note, file, timeline row, deal, match, event and any other record pointing at the
duplicate, trashed ones included, moves to the keeper; the relations come from Twenty's metadata, so a new one is
covered with no code change. Then the duplicate gets اتدمج في = the keeper and goes to the trash. Nothing is
destroyed. A keeper edited by someone while the job ran is left alone until the next run. Fields the app's jobs
compute (broker counts, nurture) are not copied: the jobs recompute them for the keeper.

Undo (by hand): take the shared phone off the keeper, restore the duplicate from the trash and clear its اتدمج في.
Records already moved stay on the keeper.

## Sub-features

- `person` اتدمج في on a merged duplicate (in the trash) and اتدمج فيه on the keeper.
- `note` the merge Note on the keeper: who was merged, the shared phone, each differing value, any جه عن طريق
  cleared because it would point the keeper at itself.
- `opsEvent` crm.person.merged in الأحداث, about the keeper.

## How to get to it (user POV)

- Add a person with New on الناس and type their phone; later add them again with the phone written another way.
  Within five minutes the second one is gone from الناس, the first one's page lists both people's calls, tasks and
  notes, and its الملاحظات tab has اتدمج: <the other name>.

## Driving it with verify.mjs

- **Setup.** `person-merge-setup`: A made with New on الناس and its phone typed on its page as 010 9999 0071 (the
  UI path saves the person empty first); a job title, a Call and a Note on A (API). B (API): phone 1099990071 +20,
  a Latin name, a city A lacks, another job title, a Task, a Call and a trashed Call. C (API): 1099990072.
- **Merge.** `person-merge-run`: person-merge-recent with `payload.now`; the API has B trashed with mergedIntoId =
  A, C live and untouched, A's city = B's, A's own job title kept, all three Calls (the trashed one read with
  trashed rows) and B's task target on A, a merge Note on A naming B and holding B's job title. After a reload A's
  page shows both live Calls on its العميل card (not the trashed one), B's Task, A's own Note and the merge Note;
  الناس no longer lists B; الأحداث lists the one crm.person.merged event about A.
- **Rerun.** `person-merge-rerun`: a second person-merge-recent reports 0 rows written.
- **Cleanup.** `cleanup-person-merge`: soft-deletes the probes, their calls, tasks and notes, and their events.

Probe phones are +201099990071 and +201099990072; a live person already on them stops the setup with their ids.
