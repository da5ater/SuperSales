# Group watcher (اللي بيقرا الجروبات)

B15 slice 2 (#77): `packages/alameen-desktop/jobs/group-watcher.mjs`, a read-only headless browser job that runs on Mohamed's machine. It reads the watched groups (بنتابعه) from Twenty, opens each group's feed sorted newest first in its own logged-in Chromium profile, scrolls until it reaches posts it already sent, posts older than 3 days, or 40 posts, and sends the new ones to `POST /s/group-posts`. Then it exits. Its run shows on شغال دلوقتي as قراية الجروبات. Steps live in `group-watcher.mjs`.

## Sub-features

- `read` the feed's top-level posts only (comments are skipped). It opens "See more" so the full text arrives, and keeps the post id, the text, the author's profile link and the time when the page shows one. Scrolling and "See more" are its only actions: it never types, reacts, comments or posts.
- `send` posts go to `/s/group-posts` in bodies of up to 200 under the group's own link, so the same group in Twenty receives them. The ids that were sent are kept in `seen.json`, so a second run sends nothing it sent before. The route dedupes on the server too.
- `run row` one jobRun row, `groups.watcher`: RUNNING with a step line per group, then DONE, STOPPED (أوقف is read between groups) or FAILED with the reason.
- `checkpoint` a redirect to Facebook's checkpoint or login page stops the whole run. It exits 3, writes FAILED with "فيسبوك طالب تأكيد أو تسجيل دخول", and saves a screenshot in the watcher's folder.

## How to get to it (user POV)

- Not started by the desktop shell yet (the next slice does that once a day). By hand: `node packages/alameen-desktop/jobs/group-watcher.mjs --login` once, to sign in to Facebook, then the run itself with `ALAMEEN_SERVER_URL` and `ALAMEEN_API_KEY` set. See `packages/alameen-desktop/jobs/README.md`.

## Driving it with verify.mjs

Preconditions: `up.sh` finished and Chromium is installed for Playwright. No Facebook account is used: the steps start the fake Facebook from `jobs/lib/fake-facebook.mjs` with 7 invented posts (one long enough to sit behind "See more") and point the watcher at it with `FACEBOOK_ORIGIN`.

- **Run.** `group-watcher-run`: a watched group is made by hand with the fake group's link. The watcher exits 0, all 7 posts arrive with full text and author links, the run row reads DONE, and the fake Facebook saw only GET requests.
- **Again.** `group-watcher-again`: a second run exits 0, its summary says created 0, and there are still 7 posts.
- **Checkpoint.** `group-watcher-checkpoint`: with the fake in checkpoint mode the watcher exits 3 and the run row reads FAILED with the Arabic reason.
- **Cleanup.** `cleanup-group-watcher`: destroys the run's posts, the group and the watcher's run row, stops the fake and removes the watcher's folder.
