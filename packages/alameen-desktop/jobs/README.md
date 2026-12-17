# Desktop jobs

## Facebook group watcher (`group-watcher.mjs`)

Reads Al-Amin's watched groups from Twenty, opens each group's feed in a logged-in headless Chromium, collects the
posts it has not sent before and sends them to `POST /s/group-posts` (the app's `src/groups/ingest.ts`, which
dedupes again on the server). Then it exits. Its run shows on شغال دلوقتي as the groups module's `watcher` job, and
أوقف ends it between two groups.

**Read-only.** It scrolls the feed and clicks "See more" / "عرض المزيد" inside a post. It never types, reacts,
comments or posts, and it opens only group pages (`/groups/<id>`): any other link in a group row is skipped as
unavailable. Facebook-specific code is all in `lib/facebook-feed.mjs`.

**When a group stops.** A group's read ends at the first of: `enough` (`WATCHER_MAX_POSTS` new posts), `old` (3 posts in
a row older than `WATCHER_MAX_AGE_DAYS`; one old post is skipped, since a pinned post can sit at the top), `seen` (3
seen posts in a row), `end` (nothing new after two scrolls) or `unavailable`. `seen.json` keeps per group
`{ ids, backlog }`. `backlog` is true when the last run ended `enough` or a chunk failed to send; while it is true the
next run skips seen posts and keeps scrolling, so a busy group is read in cap-sized runs until it is caught up. The
old format (a bare array of ids) is read as `backlog: false`. Each group's line says its reason and backlog, and the
JSON summary's `backlog` counts the groups left with one.

**When the whole run stops.** Facebook's checkpoint, two-step and login pages (by URL, or a login form on the page),
also in the middle of a read, end the run FAILED with exit 3 and a screenshot. So does a run where at least 2 groups
were tried and every one was unavailable. A group whose page fails to load or whose posts fail to send is logged and
counted as `failed`; the run goes on and ends FAILED with exit 1 at the end.

**Checkpoint pauses the group replies.** When the run ends on a checkpoint, two-step or login page, the watcher first
calls `POST /s/group-replies-pause` with `{ reason }` (`checkpoint`, which also covers the two-step page, or `login`), which turns off the
`groups.replies` kill switch on صحة الأقسام so the reply agent (`group-reply`, shadow mode) stops until a person turns
it back on. A call that fails is logged and never changes the exit code. The all-groups-unavailable end does not call it.

### Plug your Facebook in here

```bash
cd packages/alameen-desktop
yarn install   # once, for playwright-core
node jobs/group-watcher.mjs --login
```

A Chromium window opens on facebook.com. Sign in, then close the window. The login stays in the profile folder
(`$ALAMEEN_WATCHER_DIR/profile`); the watcher uses it from then on. When Facebook asks for a checkpoint or a login
again, the run ends FAILED with exit code 3 and a screenshot in `screenshots/`: run `--login` again. `--login` takes
the same lock as a run: while a run holds it, `--login` says so and exits 0, and a run started during `--login`
exits 0 with "already running".

### The desktop shell runs it once a day

Once you have signed in with `--login`, the desktop shell starts the watcher once every 24 hours while its stack
is Ready, and `alameen-desktop --run-group-watcher` asks a running shell to start it now. See the shell's
[README](../README.md#the-group-watcher-once-a-day). `alameen/dev/group-watcher.sh` is how the shell starts it,
and works the same against the docker dev stack.

### Run it by hand against the stack

```bash
export ALAMEEN_SERVER_URL=http://localhost:3000
export ALAMEEN_API_KEY=$(alameen/dev/workspace-key.sh <workspaceId>)   # dev database only
node jobs/group-watcher.mjs
```

Optional: `ALAMEEN_WATCHER_DIR` (default `~/.local/share/com.alameen.desktop/group-watcher`: `profile/`, `seen.json`,
`screenshots/`, `watcher.lock`), `FACEBOOK_ORIGIN`, `WATCHER_MAX_POSTS` (40 per group), `WATCHER_MAX_AGE_DAYS` (3),
`WATCHER_MAX_GROUPS` (30, at most 200; groups are read oldest-created first), `WATCHER_SCROLL_PAUSE_MS` (`3000-8000`), `WATCHER_CHROME` (a Chromium path),
`WATCHER_HEADED=1`. Exit codes: 0 done or stopped on request (also "already running"), 2 config error, 3 Facebook
wants a checkpoint or login (or no group could be read), 1 anything else, a failed group included. The last stdout
line is a JSON summary (`groups`, `read`, `sent`, `created`, `skipped`, `unavailable`, `failed`, `backlog`, `stopped`).

### Tests

`yarn test:jobs` runs the unit tests and the whole CLI against `lib/fake-facebook.mjs` and `lib/fake-twenty.mjs`
(needs a browser: `WATCHER_CHROME` if set, else playwright's Chromium; CI uses the runner's Chrome). `node jobs/lib/fake-facebook-cli.mjs <port> <groups.json>` serves the fake for a live check.
The selectors in `lib/facebook-feed.mjs` are tested only against the fake, so they may need one tuning pass on the
real site.
