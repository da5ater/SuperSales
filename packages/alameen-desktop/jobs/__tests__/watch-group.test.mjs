import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { chromium } from 'playwright-core';

import { startFakeFacebook } from '../lib/fake-facebook.mjs';
import { watchGroup } from '../lib/watch-group.mjs';

const SLUG = 'desouk-land';
let facebook;
let browser;

before(async () => {
  const posts = Array.from({ length: 12 }, (_, index) => ({ postId: `a${index + 1}`, text: `مطلوب شقة رقم ${index + 1}`, author: `مستخدم ${index % 3}`, age: `${index + 1}h` }));
  facebook = await startFakeFacebook({ groups: { [`/groups/${SLUG}`]: posts } });
  browser = await chromium.launch({ executablePath: process.env.WATCHER_CHROME || undefined });
});
after(async () => {
  await browser?.close();
  await facebook?.close();
});

test('a redirect to a checkpoint after the first scroll stops the group as blocked', async () => {
  facebook.setMode('checkpoint-on-scroll');
  const page = await browser.newPage();
  try {
    const result = await watchGroup(page, { link: `https://www.facebook.com/groups/${SLUG}` }, {
      origin: facebook.origin,
      seen: new Set(),
      maxPosts: 40,
      maxAgeDays: 3,
      pause: () => new Promise((resolve) => setTimeout(resolve, 300)),
      now: new Date(),
    });

    assert.equal(result.reason, 'blocked:checkpoint');
  } finally {
    await page.close();
  }
});

test('an error while reading on a page that is now a checkpoint is the blocked path, an error on a normal page is re-thrown', async () => {
  const stubPage = (urlAfterError) => {
    let url = 'https://www.facebook.com/groups/x';
    return {
      url: () => url,
      goto: async () => {},
      waitForFunction: async () => {},
      waitForLoadState: async () => {},
      // The feed is there; no login form.
      $: async (selector) => (selector.includes('feed') ? {} : null),
      locator: () => ({ filter: () => ({ all: async () => [] }) }),
      evaluate: async (fn) => {
        if (fn.name === 'readArticles') return [];
        url = urlAfterError;
        throw new Error('Execution context was destroyed');
      },
    };
  };
  const options = { origin: 'http://127.0.0.1:9', seen: new Set(), maxPosts: 40, maxAgeDays: 3, pause: async () => {}, now: new Date() };
  const group = { link: 'https://www.facebook.com/groups/x' };

  assert.equal((await watchGroup(stubPage('https://www.facebook.com/checkpoint/1/'), group, options)).reason, 'blocked:checkpoint');
  await assert.rejects(watchGroup(stubPage('https://www.facebook.com/groups/x'), group, options), /Execution context was destroyed/);
});
