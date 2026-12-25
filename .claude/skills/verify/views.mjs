// Steps for the salesperson screens of B16 slice 1 (features/views.md): the Listings board by status, the two
// saved views عروض محتاجة تأكيد and مشترين سخنين, the Property page tabs in call order, and the السوق page.
// Probe listings and people are made through the API with names unique per run; the last step soft-deletes
// them and their events.
import { OURS, workspaceApi } from './api.mjs';
import { openTab, recordTabs } from './tabs.mjs';
import { agentWork, openToday } from './today.mjs';

const SAMPLE = { flat: 'a1a00000-0000-4000-8000-000002000001' };
const STATUSES = ['Available', 'Needs confirmation', 'Reserved', 'Sold', 'Withdrawn'];
const PROPERTY_TABS = ['Property', 'Documents', 'Price', 'Photos', 'Price history', 'More', 'Activity', 'Tasks', 'Notes', 'Files'];
const MARKET_WIDGETS = ['Available listings', 'Listings to confirm', 'All sightings', 'Median sale price per m² by area', 'New sightings per week', 'Sightings by source', 'Listings by status'];

export const viewsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    available: `عرض لوحة متاح تجربة ${run}`,
    unconfirmed: `عرض لوحة محتاج تأكيد تجربة ${run}`,
    // Only the first is a hot buyer still in play: the others are hot but lost, and warm.
    hot: { key: 'hot', temperature: 'HOT', buyerStage: 'QUALIFIED' },
    lost: { key: 'lost', temperature: 'HOT', buyerStage: 'LOST' },
    warm: { key: 'warm', temperature: 'WARM', buyerStage: 'QUALIFIED' },
  };
  const personName = (p) => `مشتري ${p.key} تجربة ${run}`;
  const ids = { listings: [], people: [] };

  const { graphql, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const expectAbsent = async (page, text, what) => {
    if (await page.getByText(text, { exact: true }).count()) throw new Error(`expected: ${what}`);
  };
  // Opens a saved view of an object's list page from the view picker, then reloads so it comes from the server.
  const openView = async (page, plural, view) => {
    await page.goto(`${FRONT}/objects/${plural}`);
    await page.locator('[data-testid="top-bar-title"]').waitFor();
    // The view picker is the dropdown left of the view bar (Twenty's dropdown id view-picker); its label is
    // whichever view this object last showed, which an earlier step may have left on any view.
    await page.locator('[aria-controls*="view-picker"]').filter({ visible: true }).first().click();
    await page.getByText(view, { exact: true }).filter({ visible: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
    await expectText(page, view, `the ${view} view is open after a reload`);
  };
  const tabs = recordTabs;
  const field = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).first();

  const removeProbes = async () => {
    const all = `and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]`;
    const { listings, people, viewings } = await gql(`{
      listings(filter: { name: { like: ${JSON.stringify(`%تجربة ${run}`)} }, ${all} }) { edges { node { id deletedAt } } }
      people(filter: { name: { lastName: { like: ${JSON.stringify(`%تجربة ${run}`)} } }, ${all} }) { edges { node { id deletedAt } } }
      viewings(filter: { name: { like: ${JSON.stringify(`%تجربة ${run}`)} }, ${all} }) { edges { node { id deletedAt } } } }`);
    const live = (found) => found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
    if (live(listings).length) await gql(`mutation { deleteListings(filter: { id: { in: ${JSON.stringify(live(listings))} } }) { id } }`);
    if (live(people).length) await gql(`mutation { deletePeople(filter: { id: { in: ${JSON.stringify(live(people))} } }) { id } }`);
    if (live(viewings).length) await gql(`mutation { deleteViewings(filter: { id: { in: ${JSON.stringify(live(viewings))} } }) { id } }`);
    await removeEventsAbout([...listings.edges, ...people.edges, ...viewings.edges].map((e) => e.node.id));
  };

  const steps = [
    {
      // A card sits in the column of its status: of the five column headers, the one nearest the card across.
      name: 'listings-board',
      async run({ page }) {
        const made = await gql(`mutation($data: [ListingCreateInput!]!) { createListings(data: $data) { id } }`, {
          data: [
            { name: probe.available, propertyId: SAMPLE.flat, dealType: 'SALE', status: 'AVAILABLE', askingPrice: { amountMicros: 1_850_000_000_000, currencyCode: 'EGP' } },
            { name: probe.unconfirmed, propertyId: SAMPLE.flat, dealType: 'SALE', status: 'UNCONFIRMED' },
          ],
        });
        ids.listings = made.createListings.map((l) => l.id);
        await openView(page, 'listings', 'Status board');
        for (const status of STATUSES) await expectText(page, status, `the board has a ${status} column`);
        const centre = async (locator) => { const box = await locator.boundingBox(); return box.x + box.width / 2; };
        const headers = [];
        for (const status of STATUSES) headers.push([status, await centre(page.getByText(status, { exact: true }).first())]);
        for (const [name, status] of [[probe.available, 'Available'], [probe.unconfirmed, 'Needs confirmation']]) {
          const card = page.getByText(name, { exact: true }).first();
          try { await card.waitFor({ state: 'visible', timeout: 15000 }); }
          catch { throw new Error(`expected: the card ${name} on the board`); }
          const x = await centre(card);
          const [nearest] = [...headers].sort((a, b) => Math.abs(a[1] - x) - Math.abs(b[1] - x));
          if (nearest[0] !== status) throw new Error(`the card ${name} sits under ${nearest[0]}, expected ${status}`);
        }
        await shot(page, 'listings-board');
      },
    },
    {
      name: 'listings-to-reconfirm',
      async run({ page }) {
        await openView(page, 'listings', 'Listings to confirm');
        await expectText(page, probe.unconfirmed, 'the unconfirmed probe listing in عروض محتاجة تأكيد');
        await expectAbsent(page, probe.available, 'the available probe listing left out of عروض محتاجة تأكيد');
        await shot(page, 'listings-to-reconfirm');
      },
    },
    {
      name: 'hot-buyers',
      async run({ page }) {
        const made = await gql(`mutation($data: [PersonCreateInput!]!) { createPeople(data: $data) { id } }`, {
          data: [probe.hot, probe.lost, probe.warm].map((p) => ({
            name: { firstName: 'مشتري', lastName: `${p.key} تجربة ${run}` },
            temperature: p.temperature,
            buyerStage: p.buyerStage,
          })),
        });
        ids.people = made.createPeople.map((p) => p.id);
        await openView(page, 'people', 'Hot buyers');
        await expectText(page, personName(probe.hot), 'the hot qualified buyer in مشترين سخنين');
        await expectAbsent(page, personName(probe.lost), 'the hot lost buyer left out of مشترين سخنين');
        await expectAbsent(page, personName(probe.warm), 'the warm buyer left out of مشترين سخنين');
        await shot(page, 'hot-buyers');
      },
    },
    {
      // The tabs come in call order, and each holds its own fields: licenceStatus moved off العقار to الورق. On
      // the full page Twenty pins the first tab (العقار) as the left panel, so the tab strip starts at الورق.
      name: 'property-tabs',
      async run({ page }) {
        await page.goto(`${FRONT}/object/property/${SAMPLE.flat}`);
        await page.reload();
        await tabs(page).first().waitFor();
        const titles = (await tabs(page).allInnerTexts()).map((t) => t.trim());
        const strip = PROPERTY_TABS.slice(1);
        if (titles.join('|') !== strip.join('|')) throw new Error(`the Property tabs are ${titles.join(', ')}, expected ${strip.join(', ')}`);
        for (const name of ['sizeM2', 'finishing']) {
          try { await field(page, name).waitFor({ state: 'visible', timeout: 15000 }); }
          catch { throw new Error(`the pinned العقار panel does not show the ${name} field`); }
        }
        const want = {
          Documents: { shown: ['licenceStatus', 'papersSeen'], hidden: ['marketEstimate', 'hasGasMeter'] },
          Price: { shown: ['marketEstimate', 'ourEstimate'], hidden: ['licenceStatus', 'hasGasMeter'] },
          More: { shown: ['hasGasMeter', 'purpose'], hidden: ['licenceStatus', 'marketEstimate'] },
        };
        for (const [tab, { shown, hidden }] of Object.entries(want)) {
          await openTab(page, tab);
          for (const name of shown) {
            try { await field(page, name).waitFor({ state: 'visible', timeout: 15000 }); }
            catch { throw new Error(`the ${tab} tab does not show the ${name} field`); }
          }
          for (const name of hidden) if (await field(page, name).isVisible()) throw new Error(`the ${tab} tab shows ${name}, which belongs to another tab`);
          await shot(page, `property-tabs-${tab}`);
        }
        await openTab(page, 'Price');
        await expectText(page, 'Our listings', 'the Price tab shows the Our listings card');
        await openTab(page, 'Photos');
        await expectText(page, 'Photos and video', 'the Photos tab shows its media table');
        await shot(page, 'property-tabs-media');
      },
    },
    {
      // Each chart draws (no widget error) and the count of available listings matches the server's.
      name: 'market-page',
      async run({ page }) {
        await page.goto(`${FRONT}/objects/listings`);
        await page.getByText('Market', { exact: true }).first().click();
        await page.waitForURL(/\/page\//);
        await page.reload();
        for (const title of MARKET_WIDGETS) await expectText(page, title, `the السوق page shows the ${title} widget`);
        const { listings } = await gql(`{ listings(filter: { status: { eq: AVAILABLE } }) { totalCount } }`);
        const widget = (title) => page.locator('.widget[data-widget-id]').filter({ hasText: title });
        const tile = widget('Available listings');
        try { await tile.getByText(String(listings.totalCount), { exact: true }).first().waitFor({ timeout: 15000 }); }
        catch { throw new Error(`the عروض متاحة tile shows "${(await tile.innerText()).replace(/\s+/g, ' ')}", expected ${listings.totalCount}`); }
        // The four charts each draw an svg; a widget that failed to load shows only its title and a message.
        for (const title of MARKET_WIDGETS.slice(3)) {
          try { await widget(title).locator('svg, canvas').first().waitFor({ timeout: 15000 }); }
          catch { throw new Error(`the ${title} chart drew nothing: "${(await widget(title).innerText()).replace(/\s+/g, ' ')}"`); }
        }
        const widgets = await page.locator('.widget[data-widget-id]').count();
        if (widgets !== MARKET_WIDGETS.length) throw new Error(`the السوق page has ${widgets} widgets, expected ${MARKET_WIDGETS.length}`);
        await shot(page, 'market-page');
      },
    },
    {
      // The two lists beside القرارات on اليوم. Due probes sort first (a follow-up in 2020) so the widget's first rows
      // hold them whatever the sample data has; the lost, spam and later probes and the unconfirmed listing stay out.
      name: 'today-side-widgets',
      async run({ page }) {
        const longAgo = '2020-01-01T08:00:00.000Z';
        const tomorrow = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
        const callProbes = {
          due: { followUpAt: longAgo, buyerStage: 'QUALIFIED' },
          lost: { followUpAt: longAgo, buyerStage: 'LOST' },
          sellerLost: { followUpAt: longAgo, sellerStage: 'LOST' },
          spam: { followUpAt: longAgo, lostReason: 'SPAM' },
          later: { followUpAt: tomorrow },
        };
        await gql(`mutation($data: [PersonCreateInput!]!) { createPeople(data: $data) { id } }`, {
          data: Object.entries(callProbes).map(([key, fields]) => ({ name: { firstName: 'مكالمة', lastName: `${key} تجربة ${run}` }, ...fields })),
        });
        const callName = (key) => `مكالمة ${key} تجربة ${run}`;
        await page.goto(`${FRONT}/objects/listings`);
        await openToday(page);
        await agentWork(page);
        const widget = (title) => page.locator('.widget[data-widget-id]').filter({ hasText: title });
        const inWidget = async (title, text, what) => {
          try { await widget(title).getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
          catch { throw new Error(`expected: ${what}; the widget shows "${(await widget(title).innerText()).replace(/\s+/g, ' ').slice(0, 300)}"`); }
        };
        const notInWidget = async (title, text, what) => {
          if (await widget(title).getByText(text, { exact: true }).count()) throw new Error(`expected: ${what}`);
        };
        await inWidget('Today’s calls', callName('due'), 'the overdue follow-up in Today’s calls');
        for (const key of ['lost', 'sellerLost', 'spam', 'later']) await notInWidget('Today’s calls', callName(key), `the ${key} probe left out of Today’s calls`);
        await inWidget('Listings missing Vivia requirements', probe.available, 'the available, not-ready probe listing in Listings missing Vivia requirements');
        await notInWidget('Listings missing Vivia requirements', probe.unconfirmed, 'the unconfirmed probe listing left out of Listings missing Vivia requirements');
        await shot(page, 'today-side-widgets');
      },
    },
    {
      // المعاينات الجاية and الصفقات الشغالة on اليوم. The in probe starts a minute ago, so it is today but not in the
      // future and sorts before every later viewing; done, cancelled and yesterday's booked probes stay out.
      name: 'today-viewings-deals',
      async run({ page }) {
        // In the first two minutes after midnight (the team's Cairo time) "a minute ago" is yesterday: wait them out.
        const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
        if (hour === 0 && minute < 2) await new Promise((resolve) => setTimeout(resolve, (2 - minute) * 60 * 1000));
        const at = (minutes) => new Date(Date.now() + minutes * 60 * 1000).toISOString();
        const name = { firstName: 'هالة', lastName: `معاينة تجربة ${run}` };
        const { createPerson } = await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }`, { data: { name } });
        const viewingProbes = {
          due: { startsAt: at(-1), status: 'BOOKED' },
          confirmed: { startsAt: at(48 * 60), status: 'CONFIRMED', buyerId: createPerson.id },
          done: { startsAt: at(60), status: 'DONE' },
          cancelled: { startsAt: at(120), status: 'CANCELLED' },
          yesterday: { startsAt: at(-26 * 60), status: 'BOOKED' },
        };
        const viewingName = (key) => `معاينة ${key} تجربة ${run}`;
        await gql(`mutation($data: [ViewingCreateInput!]!) { createViewings(data: $data) { id } }`, {
          data: Object.entries(viewingProbes).map(([key, fields]) => ({ name: viewingName(key), mode: 'IN_PERSON', ...fields })),
        });
        await page.goto(`${FRONT}/objects/listings`);
        await openToday(page);
        const widget = (title) => page.locator('.widget[data-widget-id]').filter({ hasText: title });
        const shows = async (title) => (await widget(title).innerText()).replace(/\s+/g, ' ').slice(0, 300);
        for (const key of ['due', 'confirmed']) {
          try { await widget('Upcoming viewings').getByText(viewingName(key), { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
          catch { throw new Error(`expected the ${key} viewing in Upcoming viewings; the widget shows "${await shows('Upcoming viewings')}"`); }
        }
        for (const key of ['done', 'cancelled', 'yesterday']) {
          if (await widget('Upcoming viewings').getByText(viewingName(key), { exact: true }).count()) throw new Error(`expected the ${key} viewing left out of Upcoming viewings`);
        }
        const rows = await widget('Upcoming viewings').getByText(new RegExp(`^معاينة (due|confirmed) تجربة ${run}$`)).allInnerTexts();
        if (rows[0] !== viewingName('due')) throw new Error(`expected the soonest viewing first in المعاينات الجاية, got ${JSON.stringify(rows)}`);
        const appointment = widget('Upcoming viewings').locator('[data-testid^="row-id-"]', { hasText: viewingName('confirmed') });
        await expectText(appointment, `${name.firstName} ${name.lastName}`, 'the buyer on the confirmed viewing');
        // The verify account uses the browser time zone. Twenty supports both 12- and 24-hour clocks.
        const times = await page.evaluate((iso) => ['en-GB', 'en-US'].map((locale) =>
          new Date(iso).toLocaleTimeString(locale, { hour: locale === 'en-GB' ? '2-digit' : 'numeric', minute: '2-digit' }).replace(/\s/g, ' ')), viewingProbes.confirmed.startsAt);
        const text = (await appointment.innerText()).replace(/\s/g, ' ');
        if (!times.some((time) => text.includes(time))) throw new Error(`expected ${times.join(' or ')} on the confirmed viewing, got "${text}"`);

        const queue = widget('Decisions');
        const anchor = queue.locator('[data-testid^="decision-"]').or(queue.getByText('No decisions right now', { exact: true })).first();
        const key = await anchor.getAttribute('data-testid');
        const offset = async () => (await anchor.boundingBox()).y - (await queue.boundingBox()).y;
        const before = await offset();
        const today = page.url();
        await appointment.getByText(viewingName('confirmed'), { exact: true }).click();
        const close = page.getByRole('button', { name: 'Close side panel' });
        await page.getByText(viewingName('confirmed'), { exact: true }).filter({ visible: true }).nth(1).waitFor();
        await close.click();
        await close.waitFor({ state: 'hidden' });
        if (page.url() !== today || await anchor.getAttribute('data-testid') !== key || Math.abs(await offset() - before) > 1)
          throw new Error('closing the viewing did not return to the same position in القرارات');

        await agentWork(page);
        try { await widget('Active deals').locator('svg, canvas').first().waitFor({ timeout: 15000 }); }
        catch { throw new Error(`the Active deals chart drew nothing: "${await shows('Active deals')}"`); }
        await shot(page, 'today-viewings-deals');
      },
    },
    {
      name: 'cleanup-views',
      async run({ page }) {
        await page.goto(`${FRONT}/objects/listings`);
        await page.reload();
        await removeProbes();
        const left = await gql(`{ listings(filter: { name: { like: ${JSON.stringify(`%تجربة ${run}`)} } }) { totalCount }
          people(filter: { name: { lastName: { like: ${JSON.stringify(`%تجربة ${run}`)} } } }) { totalCount }
          viewings(filter: { name: { like: ${JSON.stringify(`%تجربة ${run}`)} } }) { totalCount } }`);
        if (left.listings.totalCount || left.people.totalCount || left.viewings.totalCount) throw new Error(`probes still live after cleanup: ${JSON.stringify(left)}`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'views', order: 130, steps: viewsSteps };
