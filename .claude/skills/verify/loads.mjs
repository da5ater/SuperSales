#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEV = join(dirname(fileURLToPath(import.meta.url)), '../../../alameen/dev');
const env = Object.fromEntries(readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const FRONT = `http://localhost:${env.FRONT_PORT}`;
const N = Number(process.argv[2] ?? 25);
if (!process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE && /VERSION_ID="26\./.test(readFileSync('/etc/os-release', 'utf8'))) process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = 'ubuntu24.04-x64';

// Our own browser folder: `playwright install` prunes other revisions from the shared ~/.cache/ms-playwright.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= `${process.env.HOME}/.cache/alameen-playwright`;
// Imported after the line above: Playwright reads the browser folder when it loads.
const { chromium } = await import('playwright');

const stats = (ms) => {
  const s = [...ms].sort((a, b) => a - b);
  const at = (p) => s[Math.ceil(p * s.length) - 1];
  return { n: s.length, min: s[0], median: at(0.5), p95: at(0.95), max: s[s.length - 1] };
};

// The lists need rows to time: 25 fake people and 25 fake listings, each on its own fake property, made here
// in our workspace and destroyed at the end (names start with قياس, so a leftover from a crashed run is easy to find).
const OURS = execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim();
const token = execFileSync(join(DEV, 'workspace-key.sh'), [OURS], { encoding: 'utf8' }).trim();
const ACCOUNTS = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours;
const gql = async (query) => {
  const res = await fetch(`http://localhost:${env.SERVER_PORT}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const body = await res.json();
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join(' | '));
  return body.data;
};
const FIXTURES = 25;
const removeFixtures = () =>
  gql(`mutation { destroyListings(filter: { name: { like: "قياس%" } }) { id } destroyProperties(filter: { name: { like: "قياس%" } }) { id }
    destroyPeople(filter: { name: { firstName: { like: "قياس%" } } }) { id }
    destroyOpsEvents(filter: { name: { like: "%قياس%" } }) { id } }`);
await removeFixtures();
let browser;
try {
const { createProperties } = await gql(`mutation { createProperties(data: [${Array.from({ length: FIXTURES }, (_, i) => `{ name: "قياس عقار ${i}", finishing: LUX }`).join(', ')}]) { id } }`);
await gql(`mutation { createPeople(data: [${Array.from({ length: FIXTURES }, (_, i) => `{ name: { firstName: "قياس", lastName: "${i}" },
  jobTitle: "قياس وظيفة ${i}", emails: { primaryEmail: "qiyas${i}@example.com" } }`).join(', ')}]) { id } }`);
await gql(`mutation { createListings(data: [${createProperties.map((p, i) => `{ name: "قياس عرض ${i}", propertyId: "${p.id}", askingPrice: { amountMicros: ${(i + 1) * 100000000000}, currencyCode: "EGP" } }`).join(', ')}]) { id } }`);

browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const setup = await context.newPage();
setup.setDefaultTimeout(30000);
// The English verify login, so the selectors below read Twenty's English labels (the app opens in Arabic).
await setup.goto(`${FRONT}/welcome?locale=en`);
await setup.getByPlaceholder('Email').fill(ACCOUNTS.verify.email);
await setup.getByRole('button', { name: 'Continue', exact: true }).click();
await setup.getByPlaceholder('Password').fill(ACCOUNTS.verify.password);
await setup.getByRole('button', { name: 'Sign in' }).click();
await setup.getByPlaceholder('Password').waitFor({ state: 'hidden' });
await setup.goto(`${FRONT}/objects/people`);
const row = setup.locator('[data-testid^="row-id-"]', { hasText: 'qiyas0@example.com' }).first();
await row.waitFor();
const recordId = (await row.getAttribute('data-testid')).replace('row-id-', '');
await setup.close();

// Each load is a brand-new page in the signed-in context: browser HTTP cache warm (JS bundle cached), app state cold.
async function timed(url, ready) {
  const out = [];
  for (let i = 0; i < N; i++) {
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const t0 = performance.now();
    await page.goto(url, { waitUntil: 'commit' });
    await ready(page);
    out.push(Math.round(performance.now() - t0));
    await page.close();
  }
  return out;
}
const list = await timed(`${FRONT}/objects/people`, async (p) => {
  await p.locator('[data-testid^="row-id-"]').nth(19).waitFor();
});
const record = await timed(`${FRONT}/object/person/${recordId}`, async (p) => {
  await p.getByText('qiyas0@example.com').first().waitFor();
  await p.getByText('قياس وظيفة 0', { exact: true }).first().waitFor();
});
const listings = await timed(`${FRONT}/objects/listings`, async (p) => {
  await p.locator('[data-testid^="row-id-"]').nth(19).waitFor();
});
console.log(JSON.stringify({ list: stats(list), record: stats(record), listings: stats(listings) }));
} finally {
  await browser?.close();
  await removeFixtures();
}
