#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OURS, workspaceApi } from './api.mjs';
import { decisionsSteps } from './decisions.mjs';
import { dealsSteps } from './deals.mjs';
import { eventsSteps } from './events.mjs';
import { feeSteps } from './fee.mjs';
import { brokersSteps } from './brokers.mjs';
import { buyersWaitingSteps } from './buyers-waiting.mjs';
import { buyerMoneySteps } from './buyer-money.mjs';
import { leadLifecycleSteps } from './lead-lifecycle.mjs';
import { leadsSteps } from './leads.mjs';
import { listingMediaSteps } from './listing-media.mjs';
import { postsSteps } from './posts.mjs';
import { listingsSteps } from './listings.mjs';
import { makeItOursSteps } from './make-it-ours.mjs';
import { newRecord } from './new-record.mjs';
import { nurtureSteps } from './nurture.mjs';
import { offeredSteps } from './offered.mjs';
import { reportsSteps } from './reports.mjs';
import { pulseSteps } from './pulse.mjs';
import { personMergeSteps } from './person-merge.mjs';
import { referralsSteps } from './referrals.mjs';
import { rtlSteps } from './rtl.mjs';
import { variablesSteps } from './variables.mjs';
import { viewsSteps } from './views.mjs';
import { whatsappSteps } from './whatsapp.mjs';
import { RULES } from './scope-map.mjs';
import { changedFiles, describePlan, fileChecks, selectGroups, stepsFor } from './scope.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEV = join(REPO, 'alameen/dev');

function readEnv() {
  let text;
  try { text = readFileSync(join(DEV, '.env'), 'utf8'); } catch { return null; }
  return Object.fromEntries(
    text.split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)),
  );
}
const env = readEnv();
const FRONT = `http://localhost:${env?.FRONT_PORT}`;
const SERVER = `http://localhost:${env?.SERVER_PORT}`;
// The English verify login (alameen/dev/accounts.json `verify`, an Admin of عقارات الأمين), so the steps read
// Twenty's English labels and a run never changes Mohamed's or Dad's language. VERIFY_PASSWORD exists only so
// the sign-in step can be shown to fail on a wrong password.
const { ours: ACCOUNTS } = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8'));
const LOGIN = { email: ACCOUNTS.verify.email, password: process.env.VERIFY_PASSWORD ?? ACCOUNTS.verify.password };
// A person of the sample alameen/dev/seed.mjs makes: its row proves the people table loaded from the server.
const SAMPLE_PERSON = 'أحمد (عينة)';

// Playwright 1.60 refuses Ubuntu 26.04; its Ubuntu 24.04 build runs fine there.
if (!process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE && /VERSION_ID="26\./.test(readFileSync('/etc/os-release', 'utf8'))) {
  process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = 'ubuntu24.04-x64';
}

// Our own browser folder: `playwright install` prunes other revisions from the shared ~/.cache/ms-playwright.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= `${process.env.HOME}/.cache/alameen-playwright`;
// Imported after the line above: Playwright reads the browser folder when it loads.
const { chromium } = await import('playwright');

const ALLOWED_CONSOLE_ERRORS = [
  {
    pattern: /^HTTP 404 https:\/\/twenty-icons\.com\//,
    reason: 'Logos come from the external twenty-icons.com; it returns 404 for a domain it has no icon for (Twenty asks for one at sign-up). Upstream behavior, no effect on Al-Amin data.',
  },
  {
    pattern: /^REQUEST FAILED https:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])[^/\s]+\/\S* net::ERR_(TUNNEL_CONNECTION_FAILED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED)$/,
    reason: "An external host Twenty's front loads images from (twenty-icons.com logos, the twentyhq.github.io workspace placeholder) is unreachable: cloud sandboxes and offline machines block it. Only images are missing; a failure from our own server or front (localhost) still fails the run.",
  },
  {
    pattern: /^GRAPHQL ERRORS FindOneCall: Record not found$/,
    reason: "Twenty's add-new from a relation card (useAddNewRecordAndOpenSidePanel) sometimes reads the new record once before its create is visible (B6b: the id was the call just created, saved with its person). Upstream timing; the side panel shows the call and call-on-person checks it after a reload and through the API.",
  },
];

// Twenty's Person object as the alameen app relabels it (make-it-ours): menu الناس, record شخص.
const PEOPLE = { menu: 'الناس', create: 'Create new شخص', delete: 'Delete شخص' };

const runId = new Date().toISOString().replace(/[:.]/g, '-');
const ART = join(DEV, '.run/verify', runId);
const person = { first: 'Verify', last: `Probe${Date.now()}` };
const fullName = `${person.first} ${person.last}`;

const consoleErrors = [];
const shot = (page, name) => page.screenshot({ path: join(ART, `${name}.png`), fullPage: true });

const listings = listingsSteps({ FRONT, SERVER, DEV, shot });
const ours = makeItOursSteps({ FRONT, SERVER, DEV, shot });
const leads = leadsSteps({ FRONT, SERVER, DEV, shot });
const offered = offeredSteps({ FRONT, SERVER, DEV, shot });
const buyersWaiting = buyersWaitingSteps({ FRONT, SERVER, DEV, shot });
const brokers = brokersSteps({ FRONT, SERVER, DEV, shot });
const rtl = rtlSteps({ FRONT, SERVER, DEV, shot, zw });
const events = eventsSteps({ FRONT, SERVER, DEV, shot });
const decisions = decisionsSteps({ FRONT, SERVER, DEV, shot });
const leadLifecycle = leadLifecycleSteps({ FRONT, SERVER, DEV, shot });
const deals = dealsSteps({ FRONT, SERVER, DEV, shot });
const variables = variablesSteps({ FRONT, SERVER, DEV, shot });
const fee = feeSteps({ FRONT, SERVER, DEV, shot });
const reports = reportsSteps({ FRONT, SERVER, DEV, shot });
const pulse = pulseSteps({ FRONT, SERVER, DEV, shot });
const referrals = referralsSteps({ FRONT, SERVER, DEV, shot });
const { graphql, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
const listingMedia = listingMediaSteps({ FRONT, SERVER, DEV, shot });
const views = viewsSteps({ FRONT, SERVER, DEV, shot });
const posts = postsSteps({ FRONT, SERVER, DEV, shot });
const nurture = nurtureSteps({ FRONT, SERVER, DEV, shot });
const buyerMoney = buyerMoneySteps({ FRONT, SERVER, DEV, shot });
const whatsapp = whatsappSteps({ FRONT, SERVER, DEV, shot });
const personMerge = personMergeSteps({ FRONT, SERVER, DEV, shot });
// The base steps' probe person (create-person): a failed run before delete-person would leave it behind. Trashing
// a person that delete-person already trashed is fine: the read sees trashed rows too and the delete repeats.
const baseProbe = {
  async cleanup() {
    const found = await graphql(OURS, `{ people(filter: { name: { lastName: { eq: ${JSON.stringify(person.last)} } },
      and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { edges { node { id deletedAt } } } }`);
    const ids = found.people.edges.map((e) => e.node.id);
    const live = found.people.edges.filter((e) => e.node.deletedAt === null).map((e) => e.node.id);
    if (live.length) await graphql(OURS, `mutation { deletePeople(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
    await removeEventsAbout(ids);
  },
};
const people = [
  {
    name: 'sign-in',
    async run({ page, expect }) {
      // The app opens in Arabic before sign-in; ?locale=en makes this browser English until the member's own
      // locale (en for the verify login) takes over after sign-in.
      await page.goto(`${FRONT}/welcome?locale=en`);
      const email = page.getByPlaceholder('Email');
      const viaEmail = page.getByRole('button', { name: 'Continue with Email' });
      await email.or(viaEmail).first().waitFor();
      if (await viaEmail.isVisible()) await viaEmail.click(); // shown when other sign-in methods are enabled
      await email.fill(LOGIN.email);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByPlaceholder('Password').fill(LOGIN.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      // The people menu item renders behind the login modal, so it proves nothing. Signed in means the password
      // field is gone, the URL left the sign-in flow, and the app shell answers a click.
      try { await page.getByPlaceholder('Password').waitFor({ state: 'hidden', timeout: 15000 }); }
      catch { throw new Error(`sign-in did not complete: the password field is still shown (wrong credentials?) at ${page.url()}`); }
      await expect(page.getByText('Ctrl K', { exact: false }).last(), 'signed-in shell (command menu hint) is visible');
      await expect(page.getByRole('button', { name: PEOPLE.create }).or(page.getByText(PEOPLE.menu, { exact: true }).first()), `left menu shows ${PEOPLE.menu}`);
      await shot(page, 'sign-in');
    },
  },
  {
    name: 'open-people',
    async run({ page, expect }) {
      await page.getByText(PEOPLE.menu, { exact: true }).first().click();
      await page.waitForURL(/\/objects\/people/);
      await expect(page.getByRole('button', { name: PEOPLE.create }), 'create button is visible');
      await shot(page, 'open-people');
    },
  },
  {
    name: 'create-person',
    async run({ page, expect }) {
      // A name typed before Twenty has finished its create and its own reload of the table can be lost (new-record.mjs).
      await newRecord(page, () => page.getByRole('button', { name: PEOPLE.create }).click());
      const first = page.getByPlaceholder(zw('First name'));
      await first.fill(person.first);
      await page.keyboard.press('Tab'); // the name is one composite field: Tab moves first name to last name
      await page.keyboard.type(person.last);
      // The panel shows the name from the client store at once; the server has it only when this answers.
      // person-in-table reloads, so without this wait a slow save loses the race to the reload's read.
      const saved = page.waitForResponse((r) => r.request().postDataJSON()?.operationName === 'UpdateOnePerson');
      await page.keyboard.press('Enter');
      if ((await (await saved).json()).data?.updatePerson?.name?.firstName !== person.first) throw new Error(`the server did not save ${fullName}`);
      await expect(page.getByText(fullName).first(), 'the new person panel shows the name');
      await shot(page, 'create-person');
    },
  },
  {
    name: 'person-in-table',
    async run({ page, expect }) {
      await page.getByRole('button', { name: 'Close side panel' }).click();
      await expect(page.getByText(fullName).first(), `table lists ${fullName} with the side panel closed`);
      await untilSaved('people', `{ name: { lastName: { eq: ${JSON.stringify(person.last)} } } }`, 'name { firstName lastName }', { name: { firstName: person.first } });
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
    // Soft-deletes the person (Twenty's own delete) and its events, so reruns do not pile up visible test people.
    name: 'delete-person',
    async run({ page, expect }) {
      await page.getByText('Ctrl K', { exact: false }).last().click();
      await page.getByText(PEOPLE.delete, { exact: true }).click();
      await expect(page.getByText('This record has been deleted'), 'deleted-record banner');
      await page.getByText(PEOPLE.menu, { exact: true }).first().click();
      await expect(page.getByRole('button', { name: PEOPLE.create }), `back on ${PEOPLE.menu}`);
      await page.reload(); // a fresh load from the server: the client cache cannot hide a failed delete
      await expect(page.getByRole('button', { name: PEOPLE.create }), `${PEOPLE.menu} after reload`);
      await expect(page.getByText(SAMPLE_PERSON).first(), 'table loaded from the server');
      if (await page.getByText(fullName).count()) throw new Error(`${fullName} is still listed after delete and reload`);
      const { people } = await graphql(OURS, `{ people(filter: { name: { lastName: { eq: ${JSON.stringify(person.last)} } },
        and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { edges { node { id } } } }`);
      await removeEventsAbout(people.edges.map((e) => e.node.id));
      await shot(page, 'delete-person');
    },
  },
];

// Step groups in run order. A group is a feature of features/ (the name scope-map.mjs uses); `--changed` runs the
// groups a change can affect, and the full pass runs them all.
const GROUPS = {
  people,
  listings,
  'make-it-ours': ours,
  leads,
  offered,
  'buyers-waiting': buyersWaiting,
  events,
  decisions,
  brokers,
  'lead-lifecycle': leadLifecycle,
  deals,
  fee,
  variables,
  views,
  reports,
  rtl,
  'listing-media': listingMedia,
  posts,
  pulse,
  nurture,
  referrals,
  'buyer-money': buyerMoney,
  whatsapp,
  'person-merge': personMerge,
};
const STEPS = Object.entries(GROUPS).flatMap(([group, steps]) => steps.map((step) => ({ ...step, group })));

// Twenty hides zero-width characters inside some UI strings (placeholders); match through them.
function zw(text) {
  return new RegExp([...text].join('[\\u200b-\\u200d]*'));
}

const expect = async (locator, what) => {
  try { await locator.waitFor({ state: 'visible', timeout: 15000 }); }
  catch { throw new Error(`expected: ${what}`); }
};

async function doctor() {
  if (!env) {
    console.log('alameen/dev/.env is missing, the stack was never started here. Run alameen/dev/up.sh, then retry.');
    process.exit(3);
  }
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
  for (const name of mem.stale ?? []) {
    console.log(`STALE ${name} build: sources changed since it was built, the running code is old`);
    problems.push(`${name} build is stale`);
  }
  // Twenty swallows a failed pre-install at workspace creation, so assert the end state per workspace.
  try {
    console.log(execFileSync(join(DEV, 'app.sh'), ['--check'], { encoding: 'utf8' }).trimEnd());
  } catch (e) {
    console.log(`${e.stdout ?? ''}${e.stderr ?? ''}`.trimEnd() || `FAIL alameen app check: ${e.message}`);
    problems.push('alameen app missing, old or stale');
  }
  if (problems.length) {
    console.log(`\nNot drivable (${problems.join(', ')}). Run alameen/dev/up.sh (it rebuilds and restarts stale builds), then retry.`);
    process.exit(3);
  }
}

// Which steps this run takes: all, `--only a,b`, or `--changed [<base>]` (the groups the changed files can affect).
// Prints why for --changed; `--plan` stops after that.
function selectSteps(args) {
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  if (args.includes('--only') && args.includes('--changed')) {
    console.error('FAIL: --only and --changed pick steps two ways; use one');
    process.exit(2);
  }
  if (args.includes('--changed')) {
    for (const rule of RULES) {
      for (const group of rule.groups) {
        if (group !== '*' && !(group in GROUPS)) throw new Error(`scope-map.mjs: "${rule.glob}" names unknown group "${group}". Groups: ${Object.keys(GROUPS).join(', ')}`);
      }
    }
    const next = value('--changed');
    const base = next && !next.startsWith('--') ? next : 'origin/develop';
    const selection = selectGroups(changedFiles(base), RULES, fileChecks(base));
    for (const line of describePlan(selection, base)) console.log(line);
    const names = selection.full ? STEPS.map((s) => s.name) : stepsFor(STEPS, selection.groups);
    console.log(`${names.length} of ${STEPS.length} steps: ${names.join(', ')}`);
    return STEPS.filter((s) => names.includes(s.name));
  }
  // --only a,b runs those steps in list order, e.g. --only sign-in,sidebar-order.
  const only = value('--only') ?? null;
  const names = only?.split(',') ?? [];
  const selected = STEPS.filter((s) => !only || names.includes(s.name));
  if (!selected.length || selected.length !== (only ? names.length : STEPS.length)) {
    console.error(`FAIL: --only ${only ?? '(missing name)'} names no step or an unknown one. Steps: ${STEPS.map((s) => s.name).join(', ')}`);
    process.exit(2);
  }
  return selected;
}

async function main() {
  const args = process.argv.slice(2);
  // --plan needs no stack: it prints the selection and stops (--plan alone means --changed).
  if (args.includes('--plan')) {
    const planned = selectSteps(args.includes('--changed') || args.includes('--only') ? args : [...args, '--changed']);
    if (!args.includes('--changed')) console.log(`${planned.length} of ${STEPS.length} steps: ${planned.map((s) => s.name).join(', ')}`);
    return;
  }
  await doctor();
  if (args.includes('--doctor')) return;
  const selected = selectSteps(args);
  mkdirSync(ART, { recursive: true });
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
  // Twenty answers GraphQL failures with HTTP 200 and an `errors` body, so read those too.
  const pendingBodies = [];
  page.on('response', (r) => {
    if (r.status() >= 400) consoleErrors.push(`HTTP ${r.status()} ${r.url()}`);
    else if (/\/(graphql|metadata)\b/.test(new URL(r.url()).pathname) && r.request().method() === 'POST') {
      pendingBodies.push(r.json().then((body) => {
        for (const b of Array.isArray(body) ? body : [body]) {
          if (Array.isArray(b?.errors) && b.errors.length) {
            consoleErrors.push(`GRAPHQL ERRORS ${r.request().postDataJSON()?.operationName ?? '?'}: ${b.errors.map((e) => e.message).join(' | ')}`);
          }
        }
      }).catch(() => {})); // not JSON, or the page navigated away: nothing to read
    }
  });

  const started = Date.now();
  let failed = null;
  for (const step of selected) {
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

  if (failed) {
    for (const steps of [baseProbe, listings, ours, leads, offered, buyersWaiting, events, listingMedia, posts, decisions, brokers, deals, fee, variables, leadLifecycle, views, reports, pulse, nurture, referrals, buyerMoney, whatsapp, personMerge]) {
      await steps.cleanup().then(() => console.log('     removed the probe records of the failed run'), (e) => console.log(`     could not remove the probe records: ${e.message}`));
    }
  }

  // A streaming response (subscription) never finishes its body; give the rest a few seconds, then move on.
  await Promise.race([Promise.all(pendingBodies), new Promise((res) => setTimeout(res, 5000))]);
  const unexpected = consoleErrors.filter((e) => !ALLOWED_CONSOLE_ERRORS.some((a) => a.pattern.test(e)));
  const listed = [...new Set(unexpected)].map((e) => '  ' + e.slice(0, 300)).join('\n');
  if (!failed && unexpected.length) {
    failed = 'console-errors';
    await shot(page, 'FAIL-console-errors').catch(() => {});
    console.log(`FAIL console-errors (${unexpected.length}):\n${listed}`);
  } else if (unexpected.length) {
    // A failed step's cause is often a server answer (a GraphQL error on a save): print what the run saw.
    console.log(`     console errors seen before the failure (${unexpected.length}):\n${listed}`);
  }
  await browser.close();

  console.log(`\nverify ${failed ? 'FAILED at ' + failed : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)}s, evidence: ${ART}`);
  console.log(execFileSync(join(DEV, 'status.sh'), { encoding: 'utf8' }));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
