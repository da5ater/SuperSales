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

const launch = (config, headless) =>
  chromium.launchPersistentContext(config.profileDir, { headless, executablePath: config.chrome });

// Headed, at Facebook's front page, until Mohamed closes the window: the "plug your key here" step.
const login = async (env) => {
  const config = readLoginConfig(env);
  mkdirSync(config.profileDir, { recursive: true });
  const context = await launch(config, false);
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(`${config.facebookOrigin}/`);
  console.log('Sign in to Facebook in the window, then close it.');
  await new Promise((resolve) => context.on('close', resolve));
  return EXIT.done;
};

const readGroups = async (config, client, run, context, summary) => {
  const page = context.pages()[0] ?? (await context.newPage());
  const groups = await client.watchedGroups();
  let store = loadSeen(config.seenFile);
  const pause = makePause(config.pauseMs);
  for (const [index, group] of groups.entries()) {
    if (index > 0 && (await run.checkStop())) {
      summary.stopped = true;
      return EXIT.done;
    }
    run.step(`بقرا ${group.name} (${index + 1}/${groups.length})`, (index / groups.length) * 100);
    const { posts, reason } = await watchGroup(page, group, {
      origin: config.facebookOrigin,
      seen: new Set(store[group.link] ?? []),
      maxPosts: config.maxPosts,
      maxAgeDays: config.maxAgeDays,
      pause,
      now: new Date(),
    });
    summary.groups++;
    if (reason.startsWith('blocked:')) {
      mkdirSync(config.screenshotsDir, { recursive: true });
      const file = join(config.screenshotsDir, `${new Date().toISOString().replaceAll(':', '-')}-${reason.slice('blocked:'.length)}.png`);
      await page.screenshot({ path: file }).catch((error) => console.error(`could not save the screenshot: ${error.message}`));
      console.log(`${group.name}: blocked (${reason}), screenshot ${file}`);
      return EXIT.blocked;
    }
    if (reason === 'unavailable') {
      summary.unavailable++;
      console.log(`${group.name}: unavailable, skipped`);
      continue;
    }
    summary.read += posts.length;
    const accepted = [];
    try {
      const result = posts.length ? await client.sendPosts(group, posts, accepted) : { created: 0, skipped: 0 };
      summary.created += result.created;
      summary.skipped += result.skipped;
    } finally {
      // Only what the route answered OK for is seen, so a failed chunk is read again next run.
      summary.sent += accepted.length;
      if (accepted.length) {
        store = addSeen(store, group.link, accepted);
        saveSeen(config.seenFile, store);
      }
    }
    console.log(`${group.name}: read ${posts.length} new posts (${reason}), sent ${accepted.length}`);
  }
  return EXIT.done;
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
  const summary = { groups: 0, read: 0, sent: 0, created: 0, skipped: 0, unavailable: 0, stopped: false };
  let code = EXIT.failure;
  let error = null;
  let context;
  try {
    run.step('بجيب الجروبات اللي بنتابعها');
    context = await launch(config, !config.headed);
    code = await readGroups(config, client, run, context, summary);
    if (code === EXIT.blocked) error = BLOCKED_ERROR;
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
