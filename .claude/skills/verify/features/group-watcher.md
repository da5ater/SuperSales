# Group watcher (اللي بيقرا الجروبات)

B15 slice 2 (#77): `packages/alameen-desktop/jobs/group-watcher.mjs`, a read-only headless browser job that runs on Mohamed's machine. It reads the watched groups (بنتابعه) from Twenty, opens each group's feed sorted newest first in its own logged-in Chromium profile, scrolls until it reaches posts it already sent (3 in a row), posts older than 3 days (3 in a row), or 40 posts, and sends the new ones to `POST /s/group-posts`. Then it exits. Its run shows on شغال دلوقتي as قراية الجروبات. Steps live in `group-watcher.mjs`.

## Sub-features

- `read` the feed's top-level posts only (comments are skipped). It opens "See more" so the full text arrives, and keeps the post id, the text, the author's profile link and the time when the page shows one. Scrolling and "See more" are its only actions: it never types, reacts, comments or posts.
- `send` posts go to `/s/group-posts` in bodies of up to 200 under the group's own link, so the same group in Twenty receives them. The ids that were sent are kept in `seen.json` per group with a `backlog` flag, so a second run sends nothing it sent before. A run that stopped at the 40-post cap, or whose send failed, leaves `backlog: true`, and the next run skips seen posts and keeps scrolling until it has read the rest. The route dedupes on the server too.
- `run row` one jobRun row, `groups.watcher`: RUNNING with a step line per group, then DONE, STOPPED (أوقف is read between groups) or FAILED with the reason.
- `checkpoint` a redirect to Facebook's checkpoint, two-step or login page, or a login form where the feed should be, stops the whole run, also in the middle of a read. It exits 3, writes FAILED with "فيسبوك طالب تأكيد أو تسجيل دخول", and saves a screenshot in the watcher's folder. On a checkpoint, login or two-step page it also calls `POST /s/group-replies-pause`, which turns the ردود الجروبات kill switch off (B15 slice 6, `group-replies.md`); a failed call is logged and the exit stays 3. Two or more groups that are all unavailable end the run the same way with "مقدرتش أقرا ولا جروب".
- `failed group` a group whose posts cannot be sent, or whose page times out, is counted as `failed`; the run reads the other groups, then ends FAILED (exit 1) with "فشلت قراية <n> جروب".
- `lock` `--login` and a run share one lock: whichever is second exits 0 and says so.

## How to get to it (user POV)

- Started by the desktop shell once a day (B15 slice 3, `src-tauri/src/daily.rs`) through `alameen/dev/group-watcher.sh`, which finds عقارات الأمين, mints its API key and sets the server URL; the steps run it the same way. Sign in once with `alameen/dev/group-watcher.sh --login`. See `packages/alameen-desktop/README.md`.

## Driving it with verify.mjs

Preconditions: `up.sh` finished, `yarn install` has run in `packages/alameen-desktop` (it installs `playwright-core`), and Chromium is installed for Playwright (or `WATCHER_CHROME` names one). No Facebook account is used: the steps start the fake Facebook from `jobs/lib/fake-facebook.mjs` with 7 invented posts (one long enough to sit behind "See more") and point the watcher at it with `FACEBOOK_ORIGIN`.

- **Run.** `group-watcher-run`: a watched group is made by hand with the fake group's link. The watcher exits 0, all 7 posts arrive with full text and author links, the run row reads DONE, and the fake Facebook saw only GET requests.
- **Again.** `group-watcher-again`: a second run exits 0, its summary says created 0, and there are still 7 posts.
- **Checkpoint.** `group-watcher-checkpoint`: with the fake in checkpoint mode the watcher exits 3, the run row reads FAILED with the Arabic reason, ردود الجروبات reads off (changed by فيسبوك) and group-reply is refused. Cleanup turns the switch back on.
- **Cleanup.** `cleanup-group-watcher`: destroys the run's posts, the group and the watcher's run row, stops the fake and removes the watcher's folder.
