# Verified caller duplicates (#64, #255)

Both scheduled jobs report shared phones and repair links to previously merged records. Neither job authorizes
a merge. A verified pair requires a signed-in operator with update and soft-delete rights. In the authenticated
caller lookup, request review with the shared number and review=merge. After independent identity verification,
submit action=merge with that query, the returned revision, confirmed=true, the older keeperId and the exact
duplicateId. A changed revision requires another review. If the final trash operation failed, repeat this review for the same pair. Only merge review can see an unfinished duplicate, and it cannot redirect it to another keeper. This maintenance operation is separate from answering a call.

The oldest person stays (the keeper). It takes what it lacks from the others: an empty field is filled from the
oldest duplicate that has it, phones, emails, lists and links are unioned, a yes (true) wins over a no, and سمسار
wins over any other broker decision. Any other value that differs stays the keeper's and is written in a Note on the
keeper (اتدمج: <name>) with the duplicate's value, and in the merge event in الأحداث; a value it cannot copy (a file)
is named there too, and the Note counts the rows that moved, per kind. The trash keeps the duplicate 14 days only. Every Call, Task, Note, file, timeline row, deal, match, event and any other record pointing at the
duplicate, trashed ones included, moves to the keeper; the relations come from Twenty's metadata, so a new one is
covered with no code change. Then the duplicate gets اتدمج في = the keeper and goes to the trash. Nothing is
destroyed. A keeper or duplicate edited by someone while the job ran is left alone until another explicit review. Fields the
app's jobs recompute (broker likelihood and counts, reply speed, nurture) are not copied: the jobs recompute them.

To undo within 14 days, restore the duplicate, clear اتدمج في and check both phone lists. The merge note records
the original duplicate ID and the row IDs grouped by relation column before any links move. Reassign those rows
to the restored ID after checking their current owner. Leave later edits alone. Compare the recorded conflicts
with the restored contact before reverting any copied fields. Keep the merge event and note as the audit trail.

## Sub-features

- `person` اتدمج في on a merged duplicate (in the trash) and اتدمج فيه on the keeper.
- `note` the merge Note on the keeper: who was merged, the shared phone, each differing value, any جه عن طريق
  cleared because it would point the keeper at itself.
- `opsEvent` crm.person.merged in الأحداث, about the keeper.

## How to get to it (user POV)

- Search for a shared phone in مين بيتصل؟. Both names remain available after scheduled checks.
  Only a separately verified merge moves the duplicate's history to the older file.

## Driving it with verify.mjs

- **Setup.** `person-merge-setup`: A made with New on الناس and its phone typed on its page as +20 10 9999 0071 (the input has no default country, so a national 010… is refused; the
  UI path saves the person empty first); a job title, مش سمسار, a Call and a Note on A (API). At least 5 s later B
  (API): phone 1099990071 +20, a Latin name, a city A lacks, another job title, سمسار, in the leads group, a Task, a
  Call and a trashed Call. C (API): 1099990072. The job's clock is B's save plus 15 minutes less a second: only B is
  in the window (and settled), so A is found by the phone search. Twenty normalizes a phone on save, so a number
  stored formatted (old imports) cannot be made here; the unit tests cover that search.
- **Merge.** `person-merge-run`: both schedules leave the pair alone, then an explicit administrator merge leaves B trashed with mergedIntoId =
  A, C live and untouched, A's city = B's, A's own job title kept, A سمسار and in the leads group, all three Calls (the trashed one read with
  trashed rows) and B's task target on A, a merge Note on A naming B and holding B's job title, the 14 days and
  the moved counts. After a reload A's
  page shows both live Calls on its العميل card (not the trashed one), B's Task, A's own Note and the merge Note;
  الناس no longer lists B; الأحداث lists the one crm.person.merged event about A.
- **Rerun.** `person-merge-rerun`: a second person-merge-recent at the same clock changes none of A, B and C and
  writes no second merge event or Note (other people of the workspace may merge in the same run).
- **Cleanup.** `cleanup-person-merge`: soft-deletes the probes, their calls, tasks and notes, and their events.

Probe phones are +201099990071 and +201099990072; a live person already on them stops the setup with their ids.
