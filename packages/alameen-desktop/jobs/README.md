# Desktop jobs

## Facebook group watcher (`group-watcher.mjs`)

Reads Al-Amin's watched groups from Twenty, opens each group's feed in a logged-in headless Chromium, collects the
posts it has not sent before and sends them to `POST /s/group-posts` (the app's `src/groups/ingest.ts`, which
dedupes again on the server). Then it exits. Its run shows on شغال دلوقتي as the groups module's `watcher` job, and
أوقف ends it between two groups.

**Read-only.** It scrolls the feed and clicks "See more" / "عرض المزيد" inside a post. It never types, reacts,
comments or posts. Facebook-specific code is all in `lib/facebook-feed.mjs`.

### Plug your Facebook in here

```bash
cd packages/alameen-desktop
yarn install   # once, for playwright-core
node jobs/group-watcher.mjs --login
```

A Chromium window opens on facebook.com. Sign in, then close the window. The login stays in the profile folder
(`$ALAMEEN_WATCHER_DIR/profile`); the watcher uses it from then on. When Facebook asks for a checkpoint or a login
again, the run ends FAILED with exit code 3 and a screenshot in `screenshots/`: run `--login` again.

### Run it by hand against the stack

```bash
export ALAMEEN_SERVER_URL=http://localhost:3000
export ALAMEEN_API_KEY=$(alameen/dev/workspace-key.sh <workspaceId>)   # dev database only
node jobs/group-watcher.mjs
```

Optional: `ALAMEEN_WATCHER_DIR` (default `~/.local/share/com.alameen.desktop/group-watcher`: `profile/`, `seen.json`,
`screenshots/`, `watcher.lock`), `FACEBOOK_ORIGIN`, `WATCHER_MAX_POSTS` (40 per group), `WATCHER_MAX_AGE_DAYS` (3),
`WATCHER_MAX_GROUPS` (30), `WATCHER_SCROLL_PAUSE_MS` (`3000-8000`), `WATCHER_CHROME` (a Chromium path),
`WATCHER_HEADED=1`. Exit codes: 0 done or stopped on request (also "already running"), 2 config error, 3 Facebook
wants a checkpoint or login, 1 anything else. The last stdout line is a JSON summary.

### Tests

`yarn test:jobs` runs the unit tests and the whole CLI against `lib/fake-facebook.mjs` and `lib/fake-twenty.mjs`
(needs Chromium). `node jobs/lib/fake-facebook-cli.mjs <port> <groups.json>` serves the fake for a live check.
The selectors in `lib/facebook-feed.mjs` are tested only against the fake, so they may need one tuning pass on the
real site.

### Not yet

The desktop shell does not start the watcher. The next slice starts it once a day.
