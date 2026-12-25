// Steps for النبض and the جديد strip on اليوم (features/pulse.md). Each "live" step opens اليوم, sets a marker on
// the window, makes the change through the API and waits for it to show with no reload: the marker still being
// there afterwards proves the page was never reloaded. The seen steps prove server state after a reload.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, workspaceApi } from './api.mjs';
import { agentWork, openToday, queueLoaded } from './today.mjs';

const HOUR = 3_600_000;
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
// The done criterion of #85 slice 3: a change shows within 5 s.
const LIVE_MS = 5000;
const LIVE_TRIES = 10;

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export const pulseSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const made = { people: [], listings: [], opsEvents: [] };
  let n = 0;
  const accounts = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours;
  const VERIFY_USER_NAME = `${accounts.verify.firstName} ${accounts.verify.lastName}`;

  const marker = async (page) => page.evaluate((value) => { window.__pulseMarker = value; }, run);
  const markerKept = async (page, what) => {
    if ((await page.evaluate(() => window.__pulseMarker)) !== run) throw new Error(`${what}: the page was reloaded, so this was not live`);
  };
  // Milliseconds until `locator` is visible, counted from `since`; throws when it takes longer than the limit.
  const showsWithin = async (locator, since, what, limit = LIVE_MS) => {
    try { await locator.first().waitFor({ state: 'visible', timeout: Math.max(1, limit - (Date.now() - since)) }); }
    catch { throw new Error(`${what} did not show within ${limit} ms with no reload`); }
    return Date.now() - since;
  };

  // Opens اليوم fresh (a reload, so what shows is the server's) and waits for the two live streams with their real
  // signals, not a sleep: the table's addQueryToEventStream for opsEvent answers true, and the strip's root turns
  // `new-listings-live` when its own stream has registered its queries. A change made before these is not live
  // news (the page reads it on load instead). Sets the no-reload marker last.
  const tableStream = (response) =>
    response.request().method() === 'POST' && (response.request().postData() ?? '').includes('addQueryToEventStream') && (response.request().postData() ?? '').includes('opsEvent');
  const openLive = async (page) => {
    await page.getByText('Today', { exact: true }).first().click();
    await page.waitForURL(/\/page\/[0-9a-f-]{36}/);
    const tableUp = page.waitForResponse(tableStream, { timeout: 30000 });
    await page.reload();
    await queueLoaded(page);
    await agentWork(page);
    const answer = await (await tableUp).json();
    if (answer?.data?.addQueryToEventStream !== true) throw new Error(`the table's event stream was refused: ${JSON.stringify(answer)}`);
    await page.locator('[data-testid="new-listings-live"]').waitFor({ state: 'visible', timeout: 30000 });
    await marker(page);
  };

  const createPerson = async (tag) => {
    const lastName = `نبض تجربة ${run}-${tag}-${++n}`;
    const id = (await gql(`mutation { createPerson(data: { name: { firstName: "عميل", lastName: ${JSON.stringify(lastName)} } }) { id } }`)).createPerson.id;
    made.people.push(id);
    return { id, name: `عميل ${lastName}` };
  };
  const createListing = async (tag, extra = '') => {
    const name = `عرض جديد تجربة ${run}-${tag}-${++n}`;
    const id = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(name)}, dealType: SALE, status: AVAILABLE,
      askingPrice: { amountMicros: 1200000000000, currencyCode: "EGP" } ${extra} }) { id } }`)).createListing.id;
    made.listings.push(id);
    return { id, name };
  };
  const stripLoaded = (page) => page.locator('[data-testid="new-listings-empty"], button[data-testid^="new-listing-"]').first()
    .waitFor({ state: 'visible', timeout: 30000 });
  const card = (page, id) => page.locator(`[data-testid="new-listing-${id}"]`);

  const removeProbes = async () => {
    const remove = async (plural, ids) => {
      if (ids.length) await gql(`mutation { delete${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    };
    if (made.listings.length) {
      const seen = (await gql(`{ listingSeens(filter: { listingId: { in: ${JSON.stringify(made.listings)} }, ${ANY_STATE} }, first: 200) { edges { node { id } } } }`)).listingSeens.edges.map((e) => e.node.id);
      await remove('ListingSeens', seen);
    }
    await remove('Listings', made.listings);
    await remove('People', made.people);
    await remove('OpsEvents', made.opsEvents);
    await removeEventsAbout([...made.listings, ...made.people]);
    // A probe's line holds this run's stamp (every line names its record).
    await gql(`mutation { deleteOpsEvents(filter: { name: { like: "%تجربة ${run}%" } }) { id } }`);
  };

  const steps = [
    {
      // A CRM change (a person made through the API) shows as a line in النبض with no reload, ten times over;
      // the line links to the person.
      name: 'pulse-live',
      async run({ page }) {
        await openLive(page);
        const delays = [];
        let last = null;
        for (let attempt = 0; attempt < LIVE_TRIES; attempt++) {
          const person = await createPerson('live');
          const since = Date.now();
          delays.push(await showsWithin(page.getByText(person.name, { exact: false }), since, `the line of ${person.name} in النبض`));
          last = person;
        }
        await markerKept(page, 'Pulse');
        console.log(`     pulse delay over ${LIVE_TRIES} tries: p50 ${median(delays)} ms, max ${Math.max(...delays)} ms (${delays.join(', ')})`);
        // The line's link: the person's chip in the row opens the person in Twenty's side panel (its Open button
        // goes to the full page).
        const row = page.locator('[data-testid^="row-id-"]').filter({ hasText: last.name }).first();
        await row.waitFor({ state: 'visible' });
        await row.locator(`a[href*="/object/person/${last.id}"]`).first().click();
        await page.getByRole('button', { name: /^Open/ }).first().click();
        await page.waitForURL(new RegExp(`/object/person/${last.id}`));
        await shot(page, 'pulse-live');
      },
    },
    {
      // A private module's event never shows in النبض; a shown module's does (so the feed is working, not empty).
      name: 'pulse-private',
      async run({ page }) {
        await openLive(page);
        const stamp = (module) => `${module === 'vivia' ? 'خاص' : 'عام'} تجربة ${run}`;
        const post = async (module) => {
          const id = (await gql(`mutation { createOpsEvent(data: { name: ${JSON.stringify(stamp(module))}, eventType: "${module}.probe", module: "${module}", version: 1,
            occurredAt: "${new Date().toISOString()}" }) { id } }`)).createOpsEvent.id;
          made.opsEvents.push(id);
        };
        await post('vivia');
        await post('crm');
        const since = Date.now();
        await showsWithin(page.getByText(stamp('crm')), since, 'a shown module\'s event');
        // The private one was written first: by now it would have shown too if it could. Check again after a reload.
        if (await page.getByText(stamp('vivia')).count()) throw new Error('a private module\'s event shows in النبض');
        await page.reload();
        await agentWork(page);
        await page.getByText(stamp('crm')).first().waitFor({ state: 'visible' });
        if (await page.getByText(stamp('vivia')).count()) throw new Error('a private module\'s event shows in النبض after a reload');
        await shot(page, 'pulse-private');
      },
    },
    {
      // A listing made through the API shows as a card in جديد with no reload, ten times over.
      name: 'new-listing-live',
      async run({ page }) {
        await openLive(page);
        const delays = [];
        for (let attempt = 0; attempt < LIVE_TRIES; attempt++) {
          const listing = await createListing('live');
          const since = Date.now();
          delays.push(await showsWithin(card(page, listing.id), since, `the card of ${listing.name} in جديد`));
          if (attempt === 0) {
            const text = await card(page, listing.id).innerText();
            for (const want of ['1,200,000 EGP', 'Sale', 'API']) if (!text.includes(want)) throw new Error(`the card reads "${text.replace(/\n/g, ' | ')}", expected ${want}`);
            if (!(await card(page, listing.id).locator('bdi').filter({ hasText: listing.name }).count())) throw new Error('the card\'s name is not inside a <bdi>');
          }
        }
        await markerKept(page, 'New');
        console.log(`     جديد delay over ${LIVE_TRIES} tries: p50 ${median(delays)} ms, max ${Math.max(...delays)} ms (${delays.join(', ')})`);
        await shot(page, 'new-listing-live');
      },
    },
    {
      // Opening a card leaves it out of this user's strip after a reload, keeps it in Dad's, and شافه on the
      // listing lists the opener.
      name: 'new-listing-seen',
      async run({ page }) {
        const listing = await createListing('seen');
        await openToday(page);
        await agentWork(page);
        await card(page, listing.id).waitFor({ state: 'visible' });
        await card(page, listing.id).click();
        await page.waitForURL(new RegExp(`/object/listing/${listing.id}`));
        await page.locator('[data-testid="seen-by-name"]').filter({ hasText: VERIFY_USER_NAME }).first().waitFor({ state: 'visible' });
        const rows = (await gql(`{ listingSeens(filter: { listingId: { eq: "${listing.id}" } }) { edges { node { id name userId } } } }`)).listingSeens.edges.map((e) => e.node);
        if (rows.length !== 1 || rows[0].name !== VERIFY_USER_NAME || !rows[0].userId) throw new Error(`expected one seen row for ${VERIFY_USER_NAME}, got ${JSON.stringify(rows)}`);

        await openToday(page);
        await agentWork(page);
        await stripLoaded(page);
        if (await card(page, listing.id).count()) throw new Error('the card is still in the strip after the user opened the listing and the page reloaded');
        const todayUrl = page.url();

        // Dad has not opened it: he is a second signed-in user in a second browser context.
        const dadContext = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
        try {
          const dad = await dadContext.newPage();
          await dad.goto(`${FRONT}/welcome?locale=en`);
          const email = dad.getByPlaceholder('Email');
          const viaEmail = dad.getByRole('button', { name: 'Continue with Email' });
          await email.or(viaEmail).first().waitFor();
          if (await viaEmail.isVisible()) await viaEmail.click();
          await email.fill(accounts.dad.email);
          await dad.getByRole('button', { name: 'Continue', exact: true }).click();
          await dad.getByPlaceholder('Password').fill(accounts.dad.password);
          await dad.getByRole('button', { name: 'Sign in' }).click();
          await dad.getByPlaceholder('Password').waitFor({ state: 'hidden', timeout: 15000 });
          await dad.goto(todayUrl);
          const { workspaceMembers } = await gql(`{ workspaceMembers(filter: { userEmail: { eq: ${JSON.stringify(accounts.dad.email)} } }) { edges { node { locale } } } }`);
          const locale = workspaceMembers.edges[0].node.locale;
          await dad.locator(`html[lang="${locale}"][dir="${locale.startsWith('ar') ? 'rtl' : 'ltr'}"]`).waitFor();
          await agentWork(dad, locale);
          await card(dad, listing.id).waitFor({ state: 'visible', timeout: 30000 });
        } finally {
          await dadContext.close();
        }
        await shot(page, 'new-listing-seen');
      },
    },
    {
      // Twenty's listing logic stamps listedAt with the creation time when it is not given, so each probe sets both.
      // A listing made 49 h ago does not show; one made 49 h ago and listed 47 h ago does; one made 47 h ago does.
      name: 'new-listing-window',
      async run({ page }) {
        const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
        const old = await createListing('old', `, createdAt: "${ago(49)}", listedAt: "${ago(49)}"`);
        const relisted = await createListing('relisted', `, createdAt: "${ago(49)}", listedAt: "${ago(47)}"`);
        const recent = await createListing('recent', `, createdAt: "${ago(47)}", listedAt: "${ago(47)}"`);
        await openToday(page);
        await agentWork(page);
        await card(page, relisted.id).waitFor({ state: 'visible' });
        await card(page, recent.id).waitFor({ state: 'visible' });
        if (await card(page, old.id).count()) throw new Error('a listing made 49 hours ago shows in جديد');
        await shot(page, 'new-listing-window');
      },
    },
    {
      name: 'cleanup-pulse',
      async run({ page }) {
        await removeProbes();
        await openToday(page);
        await agentWork(page);
        await stripLoaded(page);
        for (const id of made.listings) if (await card(page, id).count()) throw new Error(`the card of ${id} is still in جديد after cleanup`);
      },
    },
  ];

  return Object.assign(steps, { cleanup: removeProbes });
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'pulse', order: 180, steps: pulseSteps };
