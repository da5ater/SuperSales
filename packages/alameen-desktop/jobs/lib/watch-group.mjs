import { blockedReason, feedUrl, parseRelativeTime, readVisiblePosts, SELECTORS, UNAVAILABLE_TEXTS } from './facebook-feed.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const SEEN_IN_A_ROW = 3;
const EMPTY_SCROLLS = 2;
const FEED_WAIT_MS = 15_000;

const postedAt = (post, now) => post.utime ?? parseRelativeTime(post.postedAtText, now)?.toISOString() ?? null;

// Opens one group's feed and collects the posts not in `seen`, newest first, until one of the stop reasons.
// `seen` is a Set of postIds already sent; `pause` waits a random while between scrolls.
export const watchGroup = async (page, group, { origin, seen, maxPosts, maxAgeDays, pause, now }) => {
  const posts = [];
  let skipped = 0;
  const done = (reason) => ({ posts, reason, skipped });
  const blocked = () => {
    const reason = blockedReason(page.url());
    return reason ? done(`blocked:${reason}`) : null;
  };

  await page.goto(feedUrl(origin, group.link), { waitUntil: 'domcontentloaded' });
  if (blocked()) return blocked();
  // Either the feed shows up or the page says the group is not there for us.
  await page
    .waitForFunction(([feed, texts]) => document.querySelector(feed) || texts.some((text) => document.body?.innerText.includes(text)), [SELECTORS.feed, UNAVAILABLE_TEXTS], { timeout: FEED_WAIT_MS })
    .catch(() => {});
  if (blocked()) return blocked();
  if (!(await page.$(SELECTORS.feed))) return done('unavailable');

  const cutoff = now.getTime() - maxAgeDays * DAY_MS;
  const collected = new Set();
  let seenInARow = 0;
  let emptyScrolls = 0;
  for (;;) {
    const visible = await readVisiblePosts(page);
    skipped += visible.skipped;
    let added = 0;
    for (const post of visible.posts) {
      if (collected.has(post.postId)) continue;
      collected.add(post.postId);
      added++;
      const when = postedAt(post, now);
      if (when && Date.parse(when) < cutoff) return done('old');
      if (seen.has(post.postId)) {
        if (++seenInARow >= SEEN_IN_A_ROW) return done('seen');
        continue;
      }
      seenInARow = 0;
      posts.push({ postId: post.postId, text: post.text, postedAt: when, authorLink: post.authorLink });
      if (posts.length >= maxPosts) return done('enough');
    }
    emptyScrolls = added === 0 ? emptyScrolls + 1 : 0;
    if (emptyScrolls >= EMPTY_SCROLLS) return done('end');
    await page.evaluate(() => window.scrollBy(0, document.documentElement.scrollHeight));
    await pause();
    if (blocked()) return blocked();
  }
};
