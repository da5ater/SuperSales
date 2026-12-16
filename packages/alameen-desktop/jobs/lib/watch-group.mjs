import { blockedReason, feedUrl, pageBlockedReason, parseRelativeTime, readVisiblePosts, SELECTORS, waitForFeedOrNotice } from './facebook-feed.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const SEEN_IN_A_ROW = 3;
const OLD_IN_A_ROW = 3;
const EMPTY_SCROLLS = 2;
const FEED_WAIT_MS = 15_000;

const postedAt = (post, now) => post.utime ?? parseRelativeTime(post.postedAtText, now)?.toISOString() ?? null;

// Opens one group's feed and collects the posts not in `seen`, newest first, until one of the stop reasons.
// `seen` is a Set of postIds already sent; `pause` waits a random while between scrolls. With `backlog` the group's
// last run left posts behind, so seen posts are skipped and the scroll goes on until 'old', 'end' or 'enough'.
export const watchGroup = async (page, group, { origin, seen, backlog = false, maxPosts, maxAgeDays, pause, now }) => {
  const posts = [];
  let skipped = 0;
  const done = (reason) => ({ posts, reason, skipped });
  // The page check can throw while the page is navigating; that is not a block.
  const blocked = async () => {
    const reason = blockedReason(page.url()) ?? (await pageBlockedReason(page).catch(() => null));
    return reason ? done(`blocked:${reason}`) : null;
  };

  const url = feedUrl(origin, group.link);
  if (!url) return done('unavailable');
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  let stop = await blocked();
  if (stop) return stop;
  // Either the feed shows up or the page says the group is not there for us.
  await waitForFeedOrNotice(page, FEED_WAIT_MS);
  stop = await blocked();
  if (stop) return stop;
  if (!(await page.$(SELECTORS.feed))) return done('unavailable');

  const cutoff = now.getTime() - maxAgeDays * DAY_MS;
  const collected = new Set();
  let seenInARow = 0;
  let oldInARow = 0;
  let emptyScrolls = 0;
  const readFeed = async () => {
    for (;;) {
      const visible = await readVisiblePosts(page);
      skipped += visible.skipped;
      let added = 0;
      for (const post of visible.posts) {
        if (collected.has(post.postId)) continue;
        collected.add(post.postId);
        added++;
        const when = postedAt(post, now);
        // A pinned or featured post can be old at the top of a newest-first feed, so one old post is skipped.
        if (when && Date.parse(when) < cutoff) {
          if (++oldInARow >= OLD_IN_A_ROW) return done('old');
          continue;
        }
        oldInARow = 0;
        if (seen.has(post.postId)) {
          if (!backlog && ++seenInARow >= SEEN_IN_A_ROW) return done('seen');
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
      const stopped = await blocked();
      if (stopped) return stopped;
    }
  };
  try {
    return await readFeed();
  } catch (error) {
    // A redirect to a checkpoint mid-read destroys the page under us: that is the blocked path, not a crash. The
    // new page may not have committed yet (waitForLoadState returns at once on the old page), so keep checking.
    const deadline = Date.now() + 5000;
    for (;;) {
      const stopped = await blocked();
      if (stopped) return stopped;
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
};
