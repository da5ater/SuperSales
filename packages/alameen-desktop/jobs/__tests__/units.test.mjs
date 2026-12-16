import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { ConfigError, parsePauseRange, readConfig } from '../lib/config.mjs';
import { blockedReason, feedUrl, parsePostId, parseRelativeTime } from '../lib/facebook-feed.mjs';
import { acquireLock, processStartTime } from '../lib/lock.mjs';
import { addSeen, loadSeen, MAX_SEEN_PER_GROUP, saveSeen } from '../lib/seen.mjs';
import { startJobRun, uuidV5 } from '../lib/twenty.mjs';
import { watchGroup } from '../lib/watch-group.mjs';

const NOW = new Date('2026-06-10T12:00:00Z');
const hoursAgo = (hours) => new Date(NOW.getTime() - hours * 3_600_000);

test('parsePostId reads group posts, permalinks and story_fbid, and refuses ids ingest would refuse', () => {
  assert.equal(parsePostId('https://www.facebook.com/groups/desouk-land/posts/1234567890/?__cft__=x'), '1234567890');
  assert.equal(parsePostId('/groups/12345/permalink/98765/'), '98765');
  assert.equal(parsePostId('https://www.facebook.com/permalink.php?story_fbid=pfbid02abc&id=1'), 'pfbid02abc');
  assert.equal(parsePostId('https://www.facebook.com/groups/x/user/55/'), null);
  assert.equal(parsePostId('/groups/x/posts/' + 'a'.repeat(101)), null);
  assert.equal(parsePostId('/groups/x/posts/bad%20id'), null);
  assert.equal(parsePostId('not a link at all'), null);
});

test('parseRelativeTime understands English and Arabic short forms', () => {
  const cases = [
    ['Just now', 0], ['5m', 5 / 60], ['3h', 3], ['2d', 48], ['1w', 168], ['Yesterday', 24], ['3 hours ago', 3],
    ['منذ ٣ ساعات', 3], ['٣ س', 3], ['يومين', 48], ['أمس', 24], ['منذ يوم', 24], ['ساعتين', 2], ['٥ د', 5 / 60], ['الآن', 0],
  ];
  for (const [text, hours] of cases) assert.equal(parseRelativeTime(text, NOW)?.getTime(), hoursAgo(hours).getTime(), text);
  for (const text of ['December 3 at 5:10 PM', '', 'h', 'something else', null]) assert.equal(parseRelativeTime(text, NOW), null, String(text));
});

test('feedUrl opens the fake origin with the group link path, newest first', () => {
  assert.equal(feedUrl('http://127.0.0.1:9', 'https://www.facebook.com/groups/desouk-land/'), 'http://127.0.0.1:9/groups/desouk-land/?sorting_setting=CHRONOLOGICAL');
  assert.equal(feedUrl('https://www.facebook.com/', 'www.facebook.com/groups/12345'), 'https://www.facebook.com/groups/12345?sorting_setting=CHRONOLOGICAL');
});

test('feedUrl and watchGroup refuse any link that is not a group page, without opening anything', async () => {
  const links = ['https://www.facebook.com/profile.php?id=1', 'https://www.facebook.com/marketplace', 'https://www.facebook.com/groups/', 'https://www.facebook.com/groups/x/posts/1', 'not a link at all'];
  for (const link of links) assert.equal(feedUrl('http://127.0.0.1:9', link), null, link);
  const page = new Proxy({}, { get: (_, name) => () => { throw new Error(`page.${String(name)} was called`); } });
  for (const link of links) assert.equal((await watchGroup(page, { link }, { origin: 'http://127.0.0.1:9' })).reason, 'unavailable', link);
});

test('blockedReason names checkpoint and login pages only', () => {
  assert.equal(blockedReason('https://www.facebook.com/checkpoint/123/'), 'checkpoint');
  assert.equal(blockedReason('https://www.facebook.com/two_step_verification/two_factor/'), 'checkpoint');
  assert.equal(blockedReason('https://www.facebook.com/auth_platform/afad/'), 'checkpoint');
  assert.equal(blockedReason('https://www.facebook.com/login/?next=%2Fgroups%2Fx'), 'login');
  assert.equal(blockedReason('https://www.facebook.com/login.php'), 'login');
  assert.equal(blockedReason('https://www.facebook.com/groups/login-tips'), null);
  assert.equal(blockedReason('nonsense'), null);
});

test('uuidV5 equals the app\'s uid() for the watcher row', () => {
  // Computed once with the uuid package: v5('jobRun.groups.watcher', '723f1765-8d4f-4f03-b568-12cbc34d2d2c').
  assert.equal(uuidV5('jobRun.groups.watcher'), '91ac2059-af39-5e06-a57e-5f28963e4579');
});

test('seen keeps the last 500 ids per group, each once, and writes atomically', () => {
  const ids = Array.from({ length: 520 }, (_, index) => `p${index}`);
  const seen = addSeen(addSeen({}, 'group', ids, true), 'group', ['p519', 'new'], false);
  assert.equal(seen.group.ids.length, MAX_SEEN_PER_GROUP);
  assert.equal(seen.group.ids.at(-1), 'new');
  assert.equal(seen.group.ids[0], 'p21');
  assert.equal(seen.group.backlog, false);
  const dir = mkdtempSync(join(tmpdir(), 'watcher-seen-'));
  try {
    saveSeen(join(dir, 'seen.json'), seen);
    assert.deepEqual(loadSeen(join(dir, 'seen.json')), seen);
    writeFileSync(join(dir, 'broken.json'), '{nope');
    assert.deepEqual(loadSeen(join(dir, 'broken.json')), {});
    // The first version wrote a bare array per group.
    writeFileSync(join(dir, 'old.json'), JSON.stringify({ one: ['a', 'b'], bad: 7 }));
    assert.deepEqual(loadSeen(join(dir, 'old.json')), { one: { ids: ['a', 'b'], backlog: false } });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('checkStop does not wait for a write that never answers, and goes on as not stopped', async () => {
  const gql = (query) => (query.includes('createJobRuns') ? Promise.resolve({ createJobRuns: [] }) : new Promise(() => {}));
  const run = startJobRun(gql, () => new Date(), { writeTimeoutMs: 50 });
  const started = Date.now();

  assert.equal(await run.checkStop(), false);
  assert.ok(Date.now() - started < 2000);
});

test('readConfig fills defaults and names the missing value', () => {
  const config = readConfig({ ALAMEEN_SERVER_URL: 'http://localhost:3000/', ALAMEEN_API_KEY: 'k', ALAMEEN_WATCHER_DIR: '/x' });
  assert.deepEqual([config.serverUrl, config.maxPosts, config.maxAgeDays, config.maxGroups, config.facebookOrigin], ['http://localhost:3000', 40, 3, 30, 'https://www.facebook.com']);
  assert.deepEqual(config.pauseMs, { min: 3000, max: 8000 });
  assert.throws(() => readConfig({ ALAMEEN_API_KEY: 'k' }), new ConfigError('ALAMEEN_SERVER_URL is required'));
  assert.throws(() => readConfig({ ALAMEEN_SERVER_URL: 'http://a', ALAMEEN_API_KEY: 'k', WATCHER_MAX_POSTS: 'ten' }), /WATCHER_MAX_POSTS must be/);
  assert.deepEqual(parsePauseRange('50-100'), { min: 50, max: 100 });
});

test('a lock held by a live process refuses, one held by a dead or reused pid is taken over', () => {
  const dir = mkdtempSync(join(tmpdir(), 'watcher-lock-'));
  const file = join(dir, 'watcher.lock');
  try {
    const release = acquireLock(file);
    assert.equal(typeof release, 'function');
    assert.equal(acquireLock(file), null);
    release();
    // Our pid with the wrong start time is a reused pid, not a live run.
    writeFileSync(file, JSON.stringify({ pid: process.pid, startTime: '1' }));
    assert.notEqual(processStartTime(process.pid), '1');
    const taken = acquireLock(file);
    assert.equal(typeof taken, 'function');
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).pid, process.pid);
    taken();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
