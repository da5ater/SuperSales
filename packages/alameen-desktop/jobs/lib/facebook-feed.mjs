// Everything that knows Facebook's DOM and URLs lives here, so a change on the real site is a fix to this file.
// Tested only against jobs/lib/fake-facebook.mjs; the real selectors may need one tuning pass.

export const SELECTORS = {
  feed: 'div[role="feed"]',
  article: 'div[role="article"]',
  message: '[data-ad-comet-preview="message"], [data-ad-preview="message"]',
  seeMoreButton: 'div[role="button"]',
  authorLink: 'a[href*="/user/"]',
  headerLink: 'h2 a, h3 a, h4 a',
  permalinkCandidates: 'a[href*="/posts/"], a[href*="/permalink"], a[href*="story_fbid="]',
  exactTime: 'abbr[data-utime], time[datetime]',
  // A login form instead of a feed: the session is gone.
  loginForm: 'form[action*="login"], body:has(input[name="email"]):has(input[name="pass"])',
};

export const SEE_MORE_TEXT = /^\s*(See more|عرض المزيد)\s*$/;
export const UNAVAILABLE_TEXTS = ["This content isn't available", 'المحتوى ده مش متاح', 'هذا المحتوى غير متاح'];

const POST_ID = /^[\w.:-]{1,100}$/;

const asUrl = (value) => {
  try {
    const text = value.trim();
    if (text.startsWith('/')) return new URL(text, 'https://www.facebook.com');
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
};

// The group's real link decides the path; the origin decides where we open it (a fake in tests). Null for anything
// but a group page, so a hand-made link to another Facebook page is never opened.
export const feedUrl = (origin, groupLink) => {
  const link = asUrl(groupLink);
  if (!link || !/^\/groups\/[^/]+\/?$/.test(link.pathname)) return null;
  const url = new URL(`${origin.replace(/\/+$/, '')}${link.pathname}`);
  url.searchParams.set('sorting_setting', 'CHRONOLOGICAL');
  return url.toString();
};

export const blockedReason = (url) => {
  const { pathname } = asUrl(url) ?? { pathname: '' };
  if (/^\/(checkpoint|two_step_verification|auth_platform)(\/|$)/.test(pathname)) return 'checkpoint';
  if (/^\/login(\/|\.php|$)/.test(pathname)) return 'login';
  return null;
};

// Facebook sometimes answers a group URL with 200 and a login form instead of redirecting.
export const pageBlockedReason = async (page) => ((await page.$(SELECTORS.loginForm)) ? 'login' : null);

// Resolves when the feed, a login form or an "unavailable" notice is there, or after `timeout`.
export const waitForFeedOrNotice = (page, timeout) =>
  page
    .waitForFunction(([selectors, texts]) => document.querySelector(selectors.feed) || document.querySelector(selectors.loginForm) || texts.some((text) => document.body?.innerText.includes(text)), [SELECTORS, UNAVAILABLE_TEXTS], { timeout })
    .catch(() => {});

export const parsePostId = (href) => {
  const url = asUrl(href);
  if (!url) return null;
  const fromPath = /\/groups\/[^/]+\/(?:posts|permalink)\/([^/?#]+)/.exec(url.pathname)?.[1];
  const id = fromPath ?? url.searchParams.get('story_fbid');
  return id && POST_ID.test(id) ? id : null;
};

const DIGITS = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9, '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9 };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// word -> [unit in ms, default count when no number is written, a number is required]
const UNITS = {
  m: [MINUTE, 1, true], min: [MINUTE, 1, true], mins: [MINUTE, 1, true], minute: [MINUTE, 1], minutes: [MINUTE, 1],
  h: [HOUR, 1, true], hr: [HOUR, 1, true], hrs: [HOUR, 1, true], hour: [HOUR, 1], hours: [HOUR, 1],
  d: [DAY, 1, true], day: [DAY, 1], days: [DAY, 1],
  w: [7 * DAY, 1, true], wk: [7 * DAY, 1, true], wks: [7 * DAY, 1, true], week: [7 * DAY, 1], weeks: [7 * DAY, 1],
  yesterday: [DAY, 1],
  دقيقة: [MINUTE, 1], دقائق: [MINUTE, 1], دقيقتين: [MINUTE, 2], د: [MINUTE, 1, true],
  ساعة: [HOUR, 1], ساعات: [HOUR, 1], ساعتين: [HOUR, 2], س: [HOUR, 1, true],
  يوم: [DAY, 1], أيام: [DAY, 1], ايام: [DAY, 1], يومين: [DAY, 2], أمس: [DAY, 1], امس: [DAY, 1],
  أسبوع: [7 * DAY, 1], اسبوع: [7 * DAY, 1], أسابيع: [7 * DAY, 1], أسبوعين: [7 * DAY, 2], اسبوعين: [7 * DAY, 2], ع: [7 * DAY, 1, true],
};
const NOW_WORDS = new Set(['just now', 'now', 'الآن', 'الان', 'دلوقتي', 'حالا', 'حالاً']);

// Facebook's short relative times, English and Arabic; anything else (an absolute date) is unknown.
export const parseRelativeTime = (text, now) => {
  if (typeof text !== 'string') return null;
  const normal = text
    .replace(/[٠-٩۰-۹]/g, (digit) => String(DIGITS[digit]))
    .replace(/^\s*(منذ|ago)\s+|\s+ago\s*$/gi, '')
    .trim()
    .toLowerCase();
  if (NOW_WORDS.has(normal)) return new Date(now);
  const match = /^(?:(\d+)\s*)?([a-z؀-ۿ]+)$/.exec(normal);
  const unit = match && UNITS[match[2]];
  if (!unit) return null;
  const [size, fallbackCount, needsNumber] = unit;
  if (needsNumber && match[1] === undefined) return null;
  return new Date(now.getTime() - (match[1] === undefined ? fallbackCount : Number(match[1])) * size);
};

// Clicks only "See more" buttons inside a message: with scrolling, the watcher's only interaction.
const expandMessages = async (page) => {
  const buttons = page.locator(SELECTORS.message.split(', ').map((selector) => `${selector} ${SELECTORS.seeMoreButton}`).join(', ')).filter({ hasText: SEE_MORE_TEXT });
  for (const button of await buttons.all()) await button.click({ timeout: 2000 }).catch(() => {});
};

const readArticles = (selectors) => {
  const own = (element, article) => element.closest(selectors.article) === article;
  const top = [...document.querySelectorAll(`${selectors.feed} ${selectors.article}`)].filter((article) => !article.parentElement.closest(selectors.article));
  return top.map((article) => {
    const message = [...article.querySelectorAll(selectors.message)].find((element) => own(element, article));
    const author = [...article.querySelectorAll(selectors.authorLink)].find((element) => own(element, article)) ?? [...article.querySelectorAll(selectors.headerLink)].find((element) => own(element, article));
    const exact = [...article.querySelectorAll(selectors.exactTime)].find((element) => own(element, article));
    return {
      text: message ? message.innerText : '',
      authorHref: author ? author.href : null,
      utime: exact ? (exact.getAttribute('data-utime') ?? exact.getAttribute('datetime')) : null,
      links: [...article.querySelectorAll(selectors.permalinkCandidates)].filter((element) => own(element, article)).map((element) => ({ href: element.href, text: element.textContent.trim() })),
    };
  });
};

const stripSeeMore = (text) => text.replace(/(?:…|\.\.\.)?\s*(See more|عرض المزيد)\s*$/, '').trim();
const withoutQuery = (href) => {
  const url = asUrl(href);
  return url ? `${url.origin}${url.pathname}` : null;
};
// data-utime is epoch seconds; time[datetime] is ISO.
const toIso = (raw) => {
  if (!raw) return null;
  const date = /^\d+$/.test(raw) ? new Date(Number(raw) * 1000) : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

// Every top-level post now in the DOM. A post with no id or no text is counted in `skipped`, never returned.
export const readVisiblePosts = async (page) => {
  await expandMessages(page);
  const raw = await page.evaluate(readArticles, SELECTORS);
  const posts = [];
  let skipped = 0;
  for (const article of raw) {
    const link = article.links.find((candidate) => parsePostId(candidate.href));
    const text = stripSeeMore(article.text);
    if (!link || !text) {
      skipped++;
      continue;
    }
    posts.push({
      postId: parsePostId(link.href),
      text,
      postedAtText: link.text,
      utime: toIso(article.utime),
      authorLink: article.authorHref ? withoutQuery(article.authorHref) : null,
    });
  }
  return { posts, skipped };
};
