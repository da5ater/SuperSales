#!/usr/bin/env node
// Times page loads of the signed-in app, headless. Usage: node loads.mjs [count=25]
// Prints one JSON line. Called by alameen/dev/baseline.sh; read-only against the app.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEV = join(dirname(fileURLToPath(import.meta.url)), '../../../alameen/dev');
const env = Object.fromEntries(readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const FRONT = `http://localhost:${env.FRONT_PORT}`;
const N = Number(process.argv[2] ?? 25);
if (!process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE && /VERSION_ID="26\./.test(readFileSync('/etc/os-release', 'utf8'))) process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = 'ubuntu24.04-x64';

const stats = (ms) => {
  const s = [...ms].sort((a, b) => a - b);
  const at = (p) => s[Math.ceil(p * s.length) - 1]; // nearest rank
  return { n: s.length, min: s[0], median: at(0.5), p95: at(0.95), max: s[s.length - 1] };
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const setup = await context.newPage();
setup.setDefaultTimeout(30000);
await setup.goto(FRONT);
await setup.getByPlaceholder('Email').fill('tim@apple.dev');
await setup.getByRole('button', { name: 'Continue', exact: true }).click();
await setup.getByPlaceholder('Password').fill('tim@apple.dev');
await setup.getByRole('button', { name: 'Sign in' }).click();
await setup.getByPlaceholder('Password').waitFor({ state: 'hidden' });
await setup.goto(`${FRONT}/objects/people`);
const row = setup.locator('[data-testid^="row-id-"]', { hasText: 'Mark Young' }).first(); // a seeded, fake person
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
  await p.locator('[data-testid^="row-id-"]').nth(19).waitFor(); // 20th table row rendered
});
const record = await timed(`${FRONT}/object/person/${recordId}`, async (p) => {
  await p.getByText('mark.young@example.com').first().waitFor(); // Emails field value
  await p.getByText('Surveyor, minerals').first().waitFor(); // Job Title field value
});
await browser.close();
console.log(JSON.stringify({ list: stats(list), record: stats(record) }));
