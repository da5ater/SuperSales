#!/usr/bin/env node
// Screenshots of the nine main pages, for the before/after set of the Arabic RTL piece (features/rtl.md).
//   node .claude/skills/verify/rtl-shots.mjs --label before|after --as owner|verify
// owner signs in as Mohamed (Arabic), verify as the English verify login. Writes
// alameen/dev/.run/rtl-shots/<label>-<as>/NN-<page>.png at 1440x900, plus pages.json (each page's <html dir lang>
// and what proved it loaded) and errors.txt (console errors, failed requests, GraphQL errors). Sign-in uses no
// language-specific label, so the same script drives an English-only "before" build and the Arabic "after" one.
// Reads only: it creates, changes and deletes nothing (seed.mjs --ids exits before its writes).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEV = join(REPO, 'alameen/dev');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const label = arg('--label');
const as = arg('--as');
if (!/^[a-z0-9-]+$/.test(label ?? '') || !['owner', 'verify'].includes(as)) {
  console.error('usage: rtl-shots.mjs --label <before|after|...> --as <owner|verify>');
  process.exit(2);
}

const env = Object.fromEntries(readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s)));
const FRONT = `http://localhost:${env.FRONT_PORT}`;
const account = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours[as];
// The English login asks for English before sign-in too; Mohamed gets whatever the build opens in.
const entry = `${FRONT}/welcome?email=${encodeURIComponent(account.email)}${as === 'verify' ? '&locale=en' : ''}`;
const ids = JSON.parse(execFileSync('node', [join(DEV, 'seed.mjs'), '--ids'], { encoding: 'utf8' }));

if (!process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE && /VERSION_ID="26\./.test(readFileSync('/etc/os-release', 'utf8'))) {
  process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = 'ubuntu24.04-x64';
}
process.env.PLAYWRIGHT_BROWSERS_PATH ??= `${process.env.HOME}/.cache/alameen-playwright`;
const { chromium } = await import('playwright');

const OUT = join(DEV, '.run/rtl-shots', `${label}-${as}`);
mkdirSync(OUT, { recursive: true });
const errors = [];
const pages = [];

const watch = (page) => {
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`${page.url()} console.error: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${page.url()} pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().startsWith('https://twenty-icons.com/')) errors.push(`HTTP ${r.status()} ${r.url()}`);
    else if (/\/(graphql|metadata)\b/.test(new URL(r.url()).pathname) && r.request().method() === 'POST') {
      r.json().then((b) => { for (const x of [b].flat()) if (x?.errors?.length) errors.push(`GRAPHQL ${x.errors.map((e) => e.message).join(' | ')}`); }).catch(() => {});
    }
  });
};

// Waits for the page's proof of load, lets late requests settle, then shoots the viewport.
const shoot = async (page, n, name, ready) => {
  await ready.waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(800);
  const file = `${String(n).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: join(OUT, file) });
  const doc = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang }));
  pages.push({ file, url: page.url(), ...doc });
  console.log(`${file}  dir=${doc.dir || '(none)'} lang=${doc.lang}  ${page.url()}`);
};

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  watch(page);

  // 1. Sign-in page, fresh browser. Then sign in without reading any label: the form's own inputs and submit.
  await page.goto(entry);
  const submit = page.locator('form button[type="submit"]');
  const password = page.locator('input[type="password"]');
  await shoot(page, 1, 'sign-in', submit.first());
  for (let i = 0; i < 3 && !(await password.isVisible()); i++) {
    const email = page.locator('form input:not([type="password"])').first();
    if (await email.isVisible() && !(await email.inputValue())) await email.fill(account.email);
    await submit.first().click();
    await password.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  }
  await password.fill(account.password);
  await submit.first().click();
  await password.waitFor({ state: 'hidden', timeout: 20000 });

  const rows = page.locator('[data-testid^="row-id-"]').first();
  await page.goto(`${FRONT}/page/${ids.today}`);
  const decision = as === 'verify' ? /^(No decisions right now|Skip)$/ : /^(مفيش قرارات دلوقتي|تخطي)$/;
  await shoot(page, 2, 'today', page.getByText(decision).first());
  await page.goto(`${FRONT}/objects/people`);
  await shoot(page, 3, 'people', rows);
  await page.goto(`${FRONT}/objects/companies`);
  await shoot(page, 4, 'offices', page.getByText('Delta Homes (عينة)', { exact: true }).first());
  await page.goto(`${FRONT}/objects/properties`);
  await shoot(page, 5, 'properties', rows);
  await page.goto(`${FRONT}/object/person/${ids.agent}`);
  await shoot(page, 6, 'person-record', page.getByText('سعيد', { exact: false }).first());
  // Settings > Experience (SettingsPath.Experience): the language picker shows the current language.
  await page.goto(`${FRONT}/settings/experience`);
  await shoot(page, 7, 'settings-experience', page.getByText(/^(English|Arabic|العربية)$/).first());
  // Listings for sale that are available: two filters from the URL (filterUrlQueryParamsSchema).
  await page.goto(`${FRONT}/objects/listings?filter[dealType][IS][]=SALE&filter[status][IS][]=AVAILABLE`);
  await shoot(page, 8, 'listings-filtered', rows);
  await page.goto(`${FRONT}/objects/people`);
  await rows.waitFor();
  // Search results prove the menu answered: more sample names on screen than the table alone shows.
  const sample = page.getByText(/\(عينة\)/);
  const inTable = await sample.count();
  await page.keyboard.press('Control+k');
  // Typed within milliseconds of Ctrl+K, the first letter can land with the caret at 0 (عينة becomes ينةع), in
  // the before build too: wait for the search box, then let the panel settle as a person would.
  await page.locator('input:focus').waitFor();
  await page.waitForTimeout(600);
  await page.keyboard.type('عينة');
  await page.waitForFunction((n) => [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && /\(عينة\)/.test(e.textContent)).length > n, inTable, { timeout: 15000 })
    .catch(() => errors.push('command menu: no search result for عينة within 15s'));
  // Ready: the command menu's search box has focus (the page also holds hidden file inputs).
  await shoot(page, 9, 'command-menu', page.locator('input:focus'));
  await context.close();
} finally {
  await browser.close();
  writeFileSync(join(OUT, 'pages.json'), `${JSON.stringify(pages, null, 2)}\n`);
  writeFileSync(join(OUT, 'errors.txt'), [...new Set(errors)].join('\n') + '\n');
  console.log(`${pages.length} page(s), ${new Set(errors).size} error line(s): ${OUT}`);
}
