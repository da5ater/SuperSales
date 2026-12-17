#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from 'playwright-core';

import { ConfigError, makePause, readConfig, readLoginConfig } from './lib/config.mjs';
import { acquireLock } from './lib/lock.mjs';
import { addSeen, loadSeen, saveSeen } from './lib/seen.mjs';
import { createTwentyClient, startJobRun } from './lib/twenty.mjs';
import { watchGroup } from './lib/watch-group.mjs';

// Read-only: it scrolls and clicks "See more", never types, reacts, comments or posts. See jobs/README.md.

const EXIT = { done: 0, failure: 1, config: 2, blocked: 3 };
const BLOCKED_ERROR = 'فيسبوك طالب تأكيد أو تسجيل دخول: افتح الواتشر بـ --login';
const NO_GROUP_READ_ERROR = 'مقدرتش أقرا ولا جروب: يمكن محتاج --login أو فيسبوك غيّر شكل الصفحة';

const launch = (config, headless) =>
  chromium.launchPersistentContext(config.profileDir, { headless, executablePath: config.chrome });

// Headed, at Facebook's front page, until Mohamed closes the window: the "plug your key here" step. It holds the
// same lock as a run, so the two never share the profile.
const login = async (env) => {
  const config = readLoginConfig(env);
  const release = acquireLock(config.lockFile);
  if (!release) {
    console.log('the watcher is running; try again when it ends');
    return EXIT.done;
  }
  try {
    mkdirSync(config.profileDir, { recursive: true });
    const context = await launch(config, false);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`${config.facebookOrigin}/`);
    console.log('Sign in to Facebook in the window, then close it.');
    await new Promise((resolve) => context.on('close', resolve));
    return EXIT.done;
  } finally {
    release();
  }
};

const saveScreenshot = async (config, page, label) => {
  mkdirSync(config.screenshotsDir, { recursive: true });
  const file = join(config.screenshotsDir, `${new Date().toISOString().replaceAll(':', '-')}-${label}.png`);
  await page.screenshot({ path: file }).catch((error) => console.error(`could not save the screenshot: ${error.message}`));
  return file;
};

// Returns { code, error }. A group that fails (anything but blocked) is counted and the run goes on to the next.
const readGroups = async (config, client, run, context, summary) => {
  const page = context.pages()[0] ?? (await context.newPage());
  const groups = await client.watchedGroups();
  let store = loadSeen(config.seenFile);
  const pause = makePause(config.pauseMs);
  let firstFailure = null;
  try {
    for (const [index, group] of groups.entries()) {
      if (index > 0 && (await run.checkStop())) {
        summary.stopped = true;
        return { code: EXIT.done, error: null };
      }
      run.step(`بقرا ${group.name} (${index + 1}/${groups.length})`, (index / groups.length) * 100);
      summary.groups++;
      const accepted = [];
      let posts = [];
      let reason;
      let sendFailed = false;
      try {
        ({ posts, reason } = await watchGroup(page, group, {
          origin: config.facebookOrigin,
          seen: new Set(store[group.link]?.ids ?? []),
          backlog: store[group.link]?.backlog ?? false,
          maxPosts: config.maxPosts,
          maxAgeDays: config.maxAgeDays,
          pause,
          now: new Date(),
        }));
        if (reason.startsWith('blocked:')) {
          const file = await saveScreenshot(config, page, reason.slice('blocked:'.length));
          console.log(`${group.name}: blocked (${reason}), screenshot ${file}`);
          // The group replies go quiet until a person turns them back on; a failed call changes nothing here.
          await client.pauseReplies(reason.slice('blocked:'.length)).catch((error) => console.error(`could not pause the group replies: ${error.message}`));
          return { code: EXIT.blocked, error: BLOCKED_ERROR };
        }
        if (reason === 'unavailable') {
          summary.unavailable++;
          console.log(`${group.name}: unavailable, skipped`);
          continue;
        }
        summary.read += posts.length;
        try {
          const result = posts.length ? await client.sendPosts(group, posts, accepted) : { created: 0, skipped: 0 };
          summary.created += result.created;
          summary.skipped += result.skipped;
        } catch (error) {
          sendFailed = true;
          throw error;
        } finally {
          // Only what the route answered OK for is seen, so a failed chunk is read again next run.
          summary.sent += accepted.length;
        }
      } catch (error) {
        summary.failed++;
        firstFailure ??= error.message;
        console.error(`${group.name}: failed: ${error.message}`);
        // The group's seen file entry stays as it was unless posts were read and only the send failed.
        if (!sendFailed) continue;
      }
      // A capped read or an unsent chunk leaves posts behind, so the next run must not stop on seen posts.
      store = addSeen(store, group.link, accepted, sendFailed || reason === 'enough');
      saveSeen(config.seenFile, store);
      console.log(`${group.name}: read ${posts.length} new posts (${reason}), sent ${accepted.length}, backlog ${store[group.link].backlog}`);
    }
    if (summary.groups >= 2 && summary.unavailable === summary.groups) {
      const file = await saveScreenshot(config, page, 'unavailable');
      console.log(`no group could be read, screenshot ${file}`);
      return { code: EXIT.blocked, error: NO_GROUP_READ_ERROR };
    }
    if (summary.failed) return { code: EXIT.failure, error: `فشلت قراية ${summary.failed} جروب: ${firstFailure}` };
    return { code: EXIT.done, error: null };
  } finally {
    summary.backlog = groups.filter((group) => store[group.link]?.backlog).length;
  }
};

const watch = async (env) => {
  const config = readConfig(env);
  mkdirSync(config.dir, { recursive: true });
  const release = acquireLock(config.lockFile);
  if (!release) {
    console.log('already running');
    return EXIT.done;
  }
  const client = createTwentyClient(config);
  const run = startJobRun(client.gql);
  const summary = { groups: 0, read: 0, sent: 0, created: 0, skipped: 0, unavailable: 0, failed: 0, backlog: 0, stopped: false };
  let code = EXIT.failure;
  let error = null;
  let context;
  try {
    run.step('بجيب الجروبات اللي بنتابعها');
    context = await launch(config, !config.headed);
    ({ code, error } = await readGroups(config, client, run, context, summary));
  } catch (caught) {
    console.error(caught);
    error = `الواتشر وقع: ${caught.message}`;
  } finally {
    // Only the browser this run launched, through its handle.
    await context?.close().catch(() => {});
    release();
  }
  await run.end(error ? 'FAILED' : summary.stopped ? 'STOPPED' : 'DONE', error);
  console.log(JSON.stringify(summary));
  return code;
};

const main = async () => {
  try {
    process.exitCode = process.argv.includes('--login') ? await login(process.env) : await watch(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = error instanceof ConfigError ? EXIT.config : EXIT.failure;
  }
};

await main();
