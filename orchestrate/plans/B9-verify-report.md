# B9 verify report (2026-12-09)

Goal: independently verify B9 (da5ater/alameen#45) on a live dev stack. Checked out `b9c-media-file` d0e6cc0de7 (0.14.15) in /home/mohamed/Personal/alameen-b9, slot 2 (3500/3501/3532/3579, project alameen-b9), fresh database. No product code committed. Stack stopped with down.sh (volume kept; see "State left behind").

## Verdict: B9c does NOT install as committed. Everything else I could run works once that one view is reordered.

## Bugs

### BUG 1 (BLOCKER): 0.14.15 fails to install on a workspace
`alameen/dev/up.sh` on an empty database, then `app.sh`: both workspaces fail with `Validation errors occurred while syncing application manifest metadata`. Twenty's log hides the cause. I patched the built server (dist, reverted) to dump the report: one viewField fails, `INVALID_VIEW_DATA: Label identifier view field has to be in the lowest position`.
- File: packages/twenty-apps/alameen/src/views/listing-photos.view.ts:17. The view `صور العرض` lists `[F.shot, F.name, ...]`; Media's label identifier is `name`, so `name` must hold position 0. (viewField universalIdentifier 8b77b074-fcaa-5172-973b-b9b5fad60216.)
- Repro: wipe volume, `alameen/dev/up.sh`, read `alameen/dev/.run/app-install.log`. Twenty records the version even when the install failed, so a retry at 0.14.15 is refused.
- Fix (verified live): `[F.name, F.shot, F.file, ...]`. The shot sort is a separate `sorts` entry, so row order is unchanged. Patch saved at ~/.claude/orchestrate/alameen/plans/B9-verify-local-workaround.patch (also bumps version to 0.14.16, needed because the failed 0.14.15 was already published). I applied it only to keep verifying, then reverted the worktree.
- Why no earlier gate caught it: unit tests and typecheck never run Twenty's manifest validator; only a live install does. Suggest a check in app build/`manifest.spec.ts` that every view that includes the object's label identifier field puts it first.

### BUG 2 (HIGH): readiness writes bump `Listing.updatedAt` and break B6a's `match-lookback-edge`
Full `verify.mjs` fails at `match-lookback-edge` (B6a step) on 2 of 3 full runs, deterministically when the readiness trigger is quicker than the step: "a run whose window ends a millisecond after the listing saw changes: changedOffers 1".
- Cause: on listing create, the `listing-readiness` trigger writes `viviaReady`/`viviaMissing` about 0.8 s later, which bumps `updatedAt` (measured: create 17:58:21.805Z, updatedAt 17:58:22.598Z, viviaMissing filled). The step reads `updatedAt` right after create, then runs match-recent with a window ending 1 ms after it; the later bump falls inside the window. The first full run passed only because the step won the race.
- Product effect beyond the test: every readiness change (a photo added, video made public) marks the Listing as "changed" for match-recent, so it is re-matched, and the Listing's last-edit time no longer means a person edited it. Either match-recent should ignore readiness-only changes (select on fields rather than `updatedAt`) or the step must wait for readiness. Needs a decision; not fixed here.
- Repro: create a Property+Listing through GraphQL, read `updatedAt`, read again 2 s later.

### BUG 3 (LOW): replaced photo leaves orphan files forever
Replacing a Media's `file`: the new thumbnail is made, but the old thumbnail's `core.file` row and blob stay (and so does the old original; that part is Twenty's own behaviour). After the Media is destroyed both still exist (`core.file` count 1 each). Only the Media's current file and current thumbnail are removed by destroy. The app owns the old-thumbnail leak. Repro: upload photo A, wait thumbnail T1, replace file with B, destroy the Media, `select count(*) from core.file where id = T1` returns 1.

### NOTES (not bugs of B9, but they change what the handoff promises)
- No right-to-left layout exists in this Twenty build (`<html dir>` unset, computed `direction: ltr`, front has no RTL support). `listing-media.mjs` asserted `dir="rtl"` and could never pass. I relaxed that assertion (listing-media.mjs:130, now prints the dir). The UI is Arabic labels in an LTR layout: tab, table columns, sidebar all LTR. Twenty's own chrome stays English ("New chat", "Workspace", "Add New", "Calculate", boolean "False" for جاهز لفيفيا).
- The verify step `listing-vivia-tab` tab click used `.first()` on a locator that matches a hidden element and timed out at 20 s; fixed with `.filter({ visible: true })` (listing-media.mjs:108). The tab itself works.
- `<bdi>` in the task body: the page shows the text without literal tags and without a `<bdi>` element (0 in the DOM), so no raw markup shows, but the bidi isolation is not applied. Harmless in an LTR page.
- The API returns `checksum: ""` for a null checksum (DB value is NULL). The `checksum: { is: NULL }` filter still works on the real NULL.
- The sample listing is "not ready" by design: missing ROOMS, FLOOR, EDITED_VIDEO (shown in Arabic).

## Checks

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | `yarn lint` / `typecheck` / `test` | PASS | lint 0 warnings 0 errors; typecheck exit 0; test 15 files passed, 1 skipped (live.spec), 169 passed |
| 2 | Install 0.14.15 | FAIL (BUG 1) | see above. With the view reordered (0.14.16 locally) install is clean |
| 2 | `app.sh --check` | PASS at 0.14.16 | "ok alameen app 0.14.16 ... on all 2 workspaces" (run at start and end) |
| 2 | `pg_indexes` five new tables | PASS | _listingQuestion 1, _media 3 (incl. unique checksum), _mediaSend 3 (incl. unique), _post 3 (incl. unique), _postStat 1 (unique) = 11 non-pkey indexes, matches plan |
| 3a | `media.*` trigger on create and on file change | PASS | Media created with no file: checksum NULL after 4 s. File attached by update: sha256 matched my computed hash. File replaced: new sha256. Seed photos arrived hashed |
| 3b | sharp loads from deps layer; thumbnail uploads and links | PASS | 800x600 JPEG: thumbnail WebP 12,108 bytes, one `core.file` row, blob on disk, linked in `thumbnail`; widthPx/heightPx stored (original size). Seed: 6 of 6 photos have thumbnails, the DOCUMENT has none |
| 3c | destroy removes `core.file` row and blob; per-object destroy grant works | PASS | Dev-key destroy: file row 1 to 0, blob gone, thumbnail row 1 to 0, blob gone. By the app token (function destroying a duplicate): D file row 0, blob not on disk (S1 below). Destroy grant therefore works with canDestroyAllObjectRecords false |
| 3d | 20 photos at once, worker RSS | PASS | 20 distinct 4032x3024 JPEGs (0.6 MB each, smooth) created in parallel: all hashed and thumbnailed in 7.8 s. Worker tree RSS baseline 772 MiB, peak 877 MiB (+105, 4 processes), back to 773. Caveat: files were small; decode memory scales with pixels (same 12 MP) not bytes |
| 3e | four TABLE widgets in the فيفيا tab | PASS | الصور, الفيديوهات, البوستات, الأسئلة all render (screenshots), plus جاهز لفيفيا and الناقص. Photos table in shot order: ريسبشن, أوضة نوم, مطبخ, حمام, فيو, العمارة; paper scan absent; post shows example.com link; two Q&As, one with answer. Photos table also lists INTERNAL photos of the listing (shown as داخلي) |
| 4 | full `verify.mjs`, all steps | FAIL at `match-lookback-edge` (BUG 2) in 2 of 3 runs. All six B9 steps pass every time |
| 4 | run excluding that B6a step (all other 42 steps) | PASS | "verify PASSED in 137.3s" including listing-vivia-tab, vivia-context-boundary (31 tests, live read), listing-checklist, media-dedupe, media-thumbnail, cleanup-listing-media |
| 4 | rerun of the B9 steps from step 1 | PASS | passed 4 times in a row (3 reruns after the first green), leftover rows 0 |
| 5 | root `medias` filter + orderBy | PASS | `orderBy sortOrder AscNullsFirst` gave [1,2,3], `DescNullsLast` [3,2,1]; filter listingId+name returned exactly the 3 rows |
| 5 | `checksum: { is: NULL }` | PASS | returned only the NULL-checksum row; NOT_NULL excluded it |
| 5 | `<bdi>` renders | see NOTES | no raw tag shown, no bdi element |
| 5 | duplicate task targets kept Media; other listing | PASS | task `DUPLICATE_MEDIA` has targetMediaId = kept Media. Duplicate on another listing: second target `targetListingId` = the duplicate's listing, body says الصورة دي موجودة على عرض (kept listing's name). Same listing: no listing target, no extra line |
| 5 | duplicate with a MediaSend kept, checksum NULL | PASS | row survives, DB checksum NULL, no thumbnail, task title "صورة مكررة فضلت عشان اتبعتت"; the nightly run then handled 0 of 1 (not retried); kept row not in the NOT_NULL filter |
| 6 | same photo twice | PASS | S1: one live Media with that sha256; second Media's `core.file` row 0 and blob gone; original row 1. Trash original, re-upload: original restored (deletedAt null), re-upload destroyed, still one Media with the sha and one `core.file` row of that size |
| 6 | F2 (replaced photo regenerates thumbnail and size) | PASS | 800x600 replaced with 1200x400: new thumbnail id, widthPx 1200, heightPx 400 |
| 6 | readiness race (F6) live | PASS | 15 photos (5 shots) + public edited video created at once: viviaReady true, viviaMissing [] and stable 8 and 20 s later |
| 7 | Arabic/RTL screenshots | PARTIAL | Arabic labels yes, RTL layout not available (NOTES). Console: no error or warning entries at all; only `ERR_ABORTED` on navigation (metadata, a locale chunk). No HTTP 4xx/5xx, no GraphQL `errors` in the pages. Server log: only "2 workspaces found in database. In single-workspace mode ..." (246 times, expected for this stack). Worker log: no ERROR or WARN |

Screenshots: ~/.claude/orchestrate/alameen/handoffs/b9-shots/ (listing-vivia-tab.png, listing-vivia-tab-bottom.png, media-page-kitchen.png, post-page.png, task-duplicate-media.png, questions-view.png). Verify run evidence: alameen/dev/.run/verify/2026-12-09T18-08-49-744Z and earlier folders.

## Handoff records (sample data from the seed, workspace عقارات الأمين)
- Listing: http://localhost:3501/object/listing/a1a00000-0000-4000-8000-000003000001 (tab فيفيا)
- Media (kitchen photo): http://localhost:3501/object/media/a1a00000-0000-4000-8000-000010000003
- Post: http://localhost:3501/object/post/a1a00000-0000-4000-8000-000011000001
- Question: a1a00000-0000-4000-8000-000012000001 (answered), ...000002 (open)
Login mohamed@alameen.dev / mohamed@alameen.dev. The server must be started again with `alameen/dev/up.sh` (ports 3500/3501).

## State left behind
- Worktree: `git status` shows only `.claude/skills/verify/listing-media.mjs` modified (the two verify-script fixes, patch in ~/.claude/orchestrate/alameen/plans/B9-verify-script-edits.patch). Product code is reverted to d0e6cc0de7. `alameen/dev/.env` created (untracked, ignored). Nothing committed or pushed.
- The database volume holds 0.14.16 installed from the locally patched manifest. Once BUG 1 is fixed, the next build at 0.14.15 is refused ("versions only go up"), and 0.14.16 with a different manifest is refused too: the fixer should bump to 0.14.17 or higher, or run `down.sh --wipe` first.
- Stack stopped with down.sh; no chrome left; my temp files in ~/.cache/alameen-tmp removed; node_modules for this worktree stay installed.
- Unit-run first install took 4m40 (root yarn), server+front build about 6.5 min, first `up.sh` to app step about 9 min.
