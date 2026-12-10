# B9 fix round 1 brief (2026-12-09)

Goal: B9 (da5ater/alameen#45) is built as three stacked branches in /home/mohamed/Personal/alameen-b9 (yours alone): B9a `b9-listing-media` fad4e72995, B9b `b9b-readiness` 1ee2e06aa9, B9c `b9c-media-file` a96a34eb86, all on e0bb60e2a9. Since then develop merged B6a (e97a211eff) and CI #87 (b71fda4136). This round rebases the stack onto origin/develop and fixes every real finding of the review. Code only: no stack, docker, build or Playwright (a fresh verifier runs the live checks after you).

Read first: ~/.claude/orchestrate/alameen/plans/B9-review.md (the findings), B9.md (Mohamed's answers win), B9-builder-brief.md (invariants, project traps, commit identity, no push), B9-opus.md as needed.

## 1. Rebase (review finding 1)
- `git fetch` is not needed: origin/develop is already at b71fda4136 locally (if not, stop and report). Rebase B9a onto origin/develop, then B9b onto the new B9a, then B9c onto the new B9b (`git rebase --onto`), keeping each branch's own commits.
- Resolve conflicts keeping both sides' intent: api.ts (use develop's `readWhereIn` and `WITH_DELETED` fragment form everywhere B9 calls the old helpers), default.role.ts (keep MATCH soft delete, add Media soft delete + destroy, UPLOAD_FILE), seed.mjs, verify.mjs, features README, manifest snapshot (regenerate with `yarn test -u` only after checking the diff adds ids and doesn't drop develop's).
- Versions: B9a 0.14.13, B9b 0.14.14, B9c 0.14.15 (above develop's 0.14.12).
- Classify B6a's `Listing.matches` PRIVATE (it exposes buyers' wishes), and any other new field the typecheck or manifest test names.

## 2. Fixes, each with a test that fails before and passes after
- F2: replacing a photo's file regenerates its thumbnail and widthPx/heightPx (review 2). Fix the spec that encoded the old behaviour.
- F3: duplicate handling (review 3, Mohamed's answer 3 "gone + a task note"). Keep destroying the second row, but the task names the kept Media AND, when the duplicate had a listing different from the kept Media's listing (or the kept one has none), says so in the task body in Arabic ("الصورة دي موجودة على عرض <bdi>X</bdi>، غيّر العرض بتاعها لو عايزها هنا"), since functions never write the person-typed `listing`. Never destroy a Media that has any MediaSend rows: leave it, write the task saying it is a duplicate kept because it was sent, and leave its checksum null so it never reaches Vivia twice (state this in the code comment and test it).
- F4: the nightly repair catches and logs a failure per media and continues; media whose thumbnail cannot be made (sharp can't read) are not retried forever (e.g. mark processed once checksum is set and the failure is logged; choose the simplest correct marker and justify it); the nightly reads only pending media, not every media.
- F5: `viviaQuery` filters media server-side (visibility PUBLIC, checksum not null, not trashed) with a deterministic order, and a test pins the filter. Reconcile with readiness reading all media beyond 200 (page or document the cap consistently in both).
- F6: readiness writes use `updateByValue`'s guard (or an equivalent compare) so a stale run cannot overwrite a newer result; test it with a fake api where two runs interleave.
- F7: the context carries `fileId` (and label/extension) only, never a signed `url`.
- F8: unit tests for `handleMedia` with a fake api: kept, duplicate (task + destroy order), restore-then-destroy, race retry on the duplicate-entry error, clear, and the F3 sends case. Strengthen the sentinel test so composite fields (MONEY, LINKS, FILE) carry a sentinel in every inner key.
- Nit to apply: drop the cached `viviaReady`/`viviaMissing` from the context (it already computes readiness), so there is one value.
- Leave as listed nits (no change): papersCheckedBy/bumpFrequency sayable (Mohamed's "everything"), RAW public video in context, cron at 06:10, orphan temp file on failed update.

## 3. Checks
In packages/twenty-apps/alameen on each branch head: `export TMPDIR=~/.cache/alameen-tmp; yarn lint && yarn typecheck && yarn test`, all green. `git log --oneline origin/develop..b9c-media-file` shows only B9 commits. Commit each fix on the branch it belongs to (B9a fixes on B9a, then re-stack), or, if re-stacking per fix is costly, put fixes on the lowest branch they touch and rebase the ones above. Commit identity per the builder brief; no AI attribution; do not push.

You may spawn 0 agents. Report: new head SHA per branch, what each fix changed (file:line), test output tails, and anything you could not fix.
