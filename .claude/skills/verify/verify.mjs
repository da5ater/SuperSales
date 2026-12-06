#!/usr/bin/env node
// Drives the Al-Amin dev stack headless the way a user does. Usage: node verify.mjs [--only step-name]
// Steps are the STEPS list below; add a step by appending { name, run(ctx) }.
// Any failed step or unexpected browser console error exits 1 with a screenshot in the artifacts dir.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEV = join(REPO, 'alameen/dev');

// Ports come from the same env file the stack was started with.
const env = Object.fromEntries(
  readFileSync(join(DEV, '.env'), 'utf8')
    .split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)),
);
const FRONT = `http://localhost:${env.FRONT_PORT}`;
const SERVER = `http://localhost:${env.SERVER_PORT}`;
const LOGIN = { email: 'tim@apple.dev', password: 'tim@apple.dev' }; // Twenty's dev seed

// Playwright 1.60 refuses Ubuntu 26.04; its Ubuntu 24.04 build runs fine there.
if (!process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE && /VERSION_ID="26\./.test(readFileSync('/etc/os-release', 'utf8'))) {
  process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = 'ubuntu24.04-x64';
}

// Known upstream console noise. Each entry needs a written reason. Everything else fails the run.
const ALLOWED_CONSOLE_ERRORS = [
  {
    pattern: /^HTTP 404 https:\/\/twenty-icons\.com\//,
    reason: 'Company logos come from the external twenty-icons.com; it returns 404 for seed company domains it has no icon for. Upstream behavior, no effect on Al-Amin data.',
  },
];

const runId = new Date().toISOString().replace(/[:.]/g, '-');
const ART = join(DEV, '.run/verify', runId);
mkdirSync(ART, { recursive: true });
const person = { first: 'Verify', last: `Probe${Date.now()}` };
const fullName = `${person.first} ${person.last}`;

const consoleErrors = [];
const shot = (page, name) => page.screenshot({ path: join(ART, `${name}.png`), fullPage: true });

const STEPS = [
  {
    name: 'sign-in',
    async run({ page, expect }) {
      await page.goto(FRONT);
      const email = page.getByPlaceholder('Email');
      const viaEmail = page.getByRole('button', { name: 'Continue with Email' });
      await email.or(viaEmail).first().waitFor();
      if (await viaEmail.isVisible()) await viaEmail.click(); // shown when other sign-in methods are enabled
      await email.fill(LOGIN.email);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByPlaceholder('Password').fill(LOGIN.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByText('People').first(), 'left menu shows People after login');
      await shot(page, 'sign-in');
    },
  },
  {
    name: 'open-people',
    async run({ page, expect }) {
      await page.getByText('People', { exact: true }).first().click();
      await page.waitForURL(/\/objects\/people/);
      await expect(page.getByRole('button', { name: 'Create new Person' }), 'create button is visible');
      await shot(page, 'open-people');
    },
  },
  {
    name: 'create-person',
    async run({ page, expect }) {
      await page.getByRole('button', { name: 'Create new Person' }).click();
      const first = page.getByPlaceholder(zw('First name'));
      await first.fill(person.first);
      await page.keyboard.press('Tab'); // the name is one composite field: Tab moves first name to last name
      await page.keyboard.type(person.last);
      await page.keyboard.press('Enter');
      await expect(page.getByText(fullName).first(), 'the new person panel shows the name');
      await shot(page, 'create-person');
    },
  },
  {
    name: 'person-in-table',
    async run({ page, expect }) {
      await page.getByRole('button', { name: 'Close side panel' }).click();
      await expect(page.getByText(fullName).first(), `table lists ${fullName} with the side panel closed`);
      await page.reload(); // proves the row was saved by the server, not just held in the client cache
      await expect(page.getByText(fullName).first(), `table still lists ${fullName} after a reload`);
      await shot(page, 'person-in-table');
    },
  },
  {
    name: 'open-record',
    async run({ page, expect }) {
      await page.getByText(fullName).first().click();
      await page.getByRole('button', { name: /^Open/ }).click();
      await page.waitForURL(/\/object\/person\/[0-9a-f-]{36}/);
      await expect(page.getByText(fullName).first(), 'record page shows the name');
      await shot(page, 'open-record');
    },
  },
  {
    // Soft-deletes the person (Twenty's own delete), so reruns do not pile up visible test people.
    name: 'delete-person',
    async run({ page, expect }) {
      await page.getByText('Ctrl K', { exact: false }).last().click();
      await page.getByText('Delete Person', { exact: true }).click();
      await expect(page.getByText('This record has been deleted'), 'deleted-record banner');
      await page.getByText('People', { exact: true }).first().click();
      await expect(page.getByRole('button', { name: 'Create new Person' }), 'back on People');
      await expect(page.getByText('Mark Young').first(), 'table loaded');
      if (await page.getByText(fullName).count()) throw new Error(`${fullName} is still listed after delete`);
      await shot(page, 'delete-person');
    },
  },
];

// Twenty hides zero-width characters inside some UI strings (placeholders); match through them.
function zw(text) {
  return new RegExp([...text].join('[\\u200b-\\u200d]*'));
}

// Visible-within-timeout assertion that names what it checked.
const expect = async (locator, what) => {
  try { await locator.waitFor({ state: 'visible', timeout: 15000 }); }
  catch { throw new Error(`expected: ${what}`); }
};

// Read-only: is the stack worth driving? Exits 3 with the fix when it is not.
async function doctor() {
  const problems = [];
  const reach = async (name, url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch((e) => ({ ok: false, status: String(e.cause?.code ?? e.message) }));
    console.log(`${res.ok ? 'ok  ' : 'DOWN'} ${name} ${url}${res.ok ? '' : ` (${res.status})`}`);
    if (!res.ok) problems.push(name);
  };
  await reach('server', `${SERVER}/healthz`);
  await reach('front', FRONT);
  const mem = JSON.parse(execFileSync(join(DEV, 'status.sh'), ['--json'], { encoding: 'utf8' }));
  for (const [name, mib] of Object.entries(mem.processes)) {
    console.log(`${mib > 0 ? 'ok  ' : 'DOWN'} process ${name} ${mib} MiB`);
    if (mib === 0) problems.push(name);
  }
  if (problems.length) {
    console.log(`\nNot drivable (${problems.join(', ')}). Run alameen/dev/up.sh, then retry.`);
    process.exit(3);
  }
}

async function main() {
  await doctor();
  if (process.argv.includes('--doctor')) return;
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('console', (m) => {
    // Chrome's 'Failed to load resource' line carries no URL; the response/requestfailed listeners below record it with one.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(`console.error: ${m.text()}`);
  });
  page.on('requestfailed', (r) => {
    const reason = r.failure()?.errorText ?? '';
    // ERR_ABORTED is the browser cancelling its own in-flight request (our reload, a route change), not a server fault.
    if (!reason.includes('ERR_ABORTED')) consoleErrors.push(`REQUEST FAILED ${r.url()} ${reason}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  // Chrome's 'Failed to load resource' console line omits the URL, so record failing responses with it.
  page.on('response', (r) => r.status() >= 400 && consoleErrors.push(`HTTP ${r.status()} ${r.url()}`));

  const started = Date.now();
  let failed = null;
  for (const step of STEPS.filter((s) => !only || s.name === only)) {
    const t0 = Date.now();
    try {
      await step.run({ page, expect });
      console.log(`PASS ${step.name} (${Date.now() - t0} ms)`);
    } catch (e) {
      failed = step.name;
      await shot(page, `FAIL-${step.name}`).catch(() => {});
      console.log(`FAIL ${step.name}: ${e.message}\n     screenshot: ${join(ART, `FAIL-${step.name}.png`)}`);
      break;
    }
  }

  const unexpected = consoleErrors.filter((e) => !ALLOWED_CONSOLE_ERRORS.some((a) => a.pattern.test(e)));
  if (!failed && unexpected.length) {
    failed = 'console-errors';
    await shot(page, 'FAIL-console-errors').catch(() => {});
    console.log(`FAIL console-errors (${unexpected.length}):\n${[...new Set(unexpected)].map((e) => '  ' + e.slice(0, 300)).join('\n')}`);
  }
  await browser.close();

  console.log(`\nverify ${failed ? 'FAILED at ' + failed : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)}s, evidence: ${ART}`);
  console.log(execFileSync(join(DEV, 'status.sh'), { encoding: 'utf8' }));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
