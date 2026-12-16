import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { startFakeFacebook } from '../lib/fake-facebook.mjs';
import { startFakeTwenty } from '../lib/fake-twenty.mjs';

const WATCHER = join(dirname(fileURLToPath(import.meta.url)), '../group-watcher.mjs');
const BLOCKED_ERROR = 'فيسبوك طالب تأكيد أو تسجيل دخول: افتح الواتشر بـ --login';
const LONG_TEXT = `شقة للبيع في دسوق ${'بتشطيب كامل وقريبة من الخدمات '.repeat(8)}للتواصل على الخاص`;
const SLUG_A = 'desouk-land';
const SLUG_B = 'kafr-flats';
const LINK_A = `https://www.facebook.com/groups/${SLUG_A}`;
const LINK_B = `https://www.facebook.com/groups/${SLUG_B}`;

const makePosts = (prefix, count, { first } = {}) =>
  Array.from({ length: count }, (_, index) => ({
    postId: `${prefix}${index + 1}`,
    text: index === 0 && first ? first : `مطلوب شقة للإيجار رقم ${index + 1} في المنطقة`,
    author: `مستخدم ${index % 3}`,
    age: `${index + 1}h`,
  }));

const runWatcher = (env, args = []) =>
  new Promise((resolve) => {
    const child = spawn('node', [WATCHER, ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (code) => resolve({ code, stdout, stderr, summary: summaryOf(stdout) }));
  });
const summaryOf = (stdout) => {
  try {
    return JSON.parse(stdout.trim().split('\n').at(-1));
  } catch {
    return null;
  }
};

let facebook;
let twenty;
let dir;
const environment = (extra = {}) => ({
  ALAMEEN_SERVER_URL: twenty.url,
  ALAMEEN_API_KEY: twenty.apiKey,
  ALAMEEN_WATCHER_DIR: dir,
  FACEBOOK_ORIGIN: facebook.origin,
  WATCHER_SCROLL_PAUSE_MS: '50-100',
  ...extra,
});
const sentTo = (link) => twenty.ingests.filter((body) => body.group.link === link).flatMap((body) => body.posts);
const runUpdates = () => twenty.jobRuns.filter((write) => write.kind === 'update').map((write) => write.data);

describe('group watcher', () => {
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'watcher-test-'));
    facebook = await startFakeFacebook({
      groups: {
        [`/groups/${SLUG_A}`]: makePosts('a', 12, { first: LONG_TEXT }),
        [`/groups/${SLUG_B}`]: makePosts('b', 7),
      },
    });
    twenty = await startFakeTwenty({
      groups: [
        { id: 'g1', name: 'أراضي دسوق', link: LINK_A },
        { id: 'g2', name: 'شقق كفر الشيخ', link: LINK_B },
        { id: 'g3', name: 'جروب من غير لينك', link: null },
      ],
    });
  });
  afterEach(async () => {
    await facebook.close();
    await twenty.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test('reads both groups, skips comments, expands "See more", and ends the run DONE', async () => {
    const { code, summary } = await runWatcher(environment());

    assert.equal(code, 0);
    assert.deepEqual(summary, { groups: 2, read: 19, sent: 19, created: 19, skipped: 0, unavailable: 0, stopped: false });
    const first = sentTo(LINK_A);
    assert.equal(first.length, 12);
    assert.equal(first.find((post) => post.postId === 'a1').text, LONG_TEXT);
    assert.match(first[0].authorLink, new RegExp(`/groups/${SLUG_A}/user/\\d+/$`));
    assert.ok(!first.some((post) => post.text.includes('تعليق على البوست')));
    assert.equal(sentTo(LINK_B).length, 7);
    assert.ok(twenty.ingests.every((body) => body.group.link === LINK_A || body.group.link === LINK_B));

    assert.equal(twenty.jobRuns[0].data.status, 'RUNNING');
    assert.equal(twenty.jobRuns[0].data.jobKey, 'groups.watcher');
    assert.equal(twenty.jobRuns[0].data.name, 'قراية الجروبات');
    assert.equal(runUpdates().at(-1).status, 'DONE');
    assert.ok(runUpdates().some((data) => data.step === 'بقرا أراضي دسوق (1/2)'));
    assert.ok(runUpdates().every((data) => data.heartbeatAt));
    // Reading is looking only: nothing but GET reached Facebook.
    assert.ok(facebook.requests.some((request) => request.path.startsWith(`/groups/${SLUG_B}`)));
    assert.deepEqual([...new Set(facebook.requests.map((request) => request.method))], ['GET']);
  });

  test('a second run sends nothing new', async () => {
    await runWatcher(environment());
    const sentBefore = twenty.ingests.length;
    const { code, summary } = await runWatcher(environment());

    assert.equal(code, 0);
    assert.equal(summary.created, 0);
    assert.equal(summary.sent, 0);
    assert.equal(twenty.ingests.length, sentBefore);
  });

  test('a checkpoint fails the run with a screenshot and never opens the next group', async () => {
    facebook.setMode('checkpoint');
    const { code, summary } = await runWatcher(environment());

    assert.equal(code, 3);
    assert.equal(summary.groups, 1);
    const last = runUpdates().at(-1);
    assert.equal(last.status, 'FAILED');
    assert.equal(last.error, BLOCKED_ERROR);
    assert.ok(readdirSync(join(dir, 'screenshots')).some((file) => file.endsWith('-checkpoint.png')));
    assert.ok(!facebook.requests.some((request) => request.path.startsWith(`/groups/${SLUG_B}`)));
    assert.equal(twenty.ingests.length, 0);
  });

  test('a stop request after group 1 ends the run STOPPED without opening group 2', async () => {
    twenty.stopWhen((data) => data.step?.includes('(1/2)'));
    const { code, summary } = await runWatcher(environment());

    assert.equal(code, 0);
    assert.equal(summary.stopped, true);
    assert.equal(runUpdates().at(-1).status, 'STOPPED');
    assert.equal(sentTo(LINK_A).length, 12);
    assert.ok(!facebook.requests.some((request) => request.path.startsWith(`/groups/${SLUG_B}`)));
  });

  test('WATCHER_MAX_POSTS caps each group, and the next run does not send those posts again', async () => {
    const first = await runWatcher(environment({ WATCHER_MAX_POSTS: '3' }));
    assert.equal(first.summary.read, 6);

    const second = await runWatcher(environment());
    assert.equal(second.code, 0);
    assert.equal(second.summary.sent, 0);
    assert.equal(sentTo(LINK_A).length + sentTo(LINK_B).length, 6);
  });

  test('an unavailable group is skipped and the run is still DONE', async () => {
    facebook.setMode('unavailable');
    const { code, summary } = await runWatcher(environment());

    assert.equal(code, 0);
    assert.equal(summary.unavailable, 2);
    assert.equal(runUpdates().at(-1).status, 'DONE');
  });

  test('a second run started while one is running exits 0 saying so', async () => {
    const first = runWatcher(environment({ WATCHER_SCROLL_PAUSE_MS: '400-400' }));
    for (let waited = 0; !existsSync(join(dir, 'watcher.lock')) && waited < 5000; waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await runWatcher(environment());

    assert.equal(second.code, 0);
    assert.match(second.stdout, /already running/);
    assert.equal((await first).code, 0);
  });

  test('a missing key is a config error', async () => {
    const { code, stderr } = await runWatcher(environment({ ALAMEEN_API_KEY: '' }));

    assert.equal(code, 2);
    assert.match(stderr, /ALAMEEN_API_KEY is required/);
  });
});
