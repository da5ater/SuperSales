import assert from 'node:assert/strict';
import { sampleId } from '../../../alameen/dev/sample-id.mjs';
import { inventoryProbe } from './report-inventory.mjs';
// Steps for الفلوس and القمع (features/reports.md): two standalone pages of Twenty chart widgets. Each number on
// the page is compared with a GraphQL aggregate over the same filter, after a reload; a payment made through the
// API moves the money widgets after a deal-money run, and a fell-through deal's deposit stays out. Every probe
// name is unique per run and cleanup-reports soft-deletes them.
import { OURS, untilServer, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const LIVE = '{ stage: { neq: FELL_THROUGH } }';
// Twenty's short number format on a number widget: 58000 reads 58k, 1250000 reads 1.3m, 999950 reads 1m, 3
// reads 3, nothing reads -.
const short = (n) => {
  if (n === null) return '-';
  if (n >= 1e6 || +(n / 1e3).toFixed(1) >= 1000) return `${+(n / 1e6).toFixed(1)}m`;
  return n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n);
};
const egp = (pounds) => `{ amountMicros: ${pounds * 1e6}, currencyCode: "EGP" }`;
// The money sums on الفلوس: widget title and the Deal field it adds up.
const SUMS = {
  'Outstanding commission': 'commissionUncollected',
  'Expected from buyers': 'buyerExpected',
  'Collected from buyers': 'buyerCollected',
  'Deposit': 'depositAmount',
  'Partner office shares': 'partnerShareAmount',
  'Expected from sellers': 'sellerExpected',
  'Collected from sellers': 'sellerCollected',
  'Agent shares': 'realtorShareAmount',
};
// This month in Cairo time as UTC instants, the way src/jobs/monthly-target.ts cuts it.
const cairoWall = (instant) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]));
  return { year: p.year, month: p.month, asUtc: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) };
};
const cairoMonthStart = (year, month) => {
  const guess = Date.UTC(year, month - 1, 1);
  return new Date(guess - (cairoWall(guess).asUtc - guess)).toISOString();
};
// Today in Cairo, the day حصة النهارده on اليوم counts calls in.
const cairoDay = (now) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(now).map((part) => [part.type, Number(part.value)]));
  const midnight = (day) => {
    // read the offset again at the first answer, like src/jobs/monthly-target.ts, for the summer-time change day
    const guess = Date.UTC(p.year, p.month - 1, day);
    const first = guess - (cairoWall(guess).asUtc - guess);
    return new Date(guess - (cairoWall(first).asUtc - first)).toISOString();
  };
  return { start: midnight(p.day), end: midnight(p.day + 1) };
};
const cairoMonth = (now) => {
  const { year, month } = cairoWall(now.getTime());
  return { start: cairoMonthStart(year, month), end: month === 12 ? cairoMonthStart(year + 1, 1) : cairoMonthStart(year, month + 1) };
};
// First names of the per-post report's probe leads: the one from the ad, and the one whose post is picked in the UI.
const POST_LEADS = ['عميل بوست تجربة', 'عميل بوست ساكت تجربة'];
const sumField = (field) => `sum${field[0].toUpperCase()}${field.slice(1)}AmountMicros`;

export const reportsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    history: `مسار تجربة ${run}`,
    historyCall: `مكالمة مسار تجربة ${run}`,
    deal: `صفقة تقارير تجربة ${run}`,
    payment: `دفعة تقارير تجربة ${run}`,
    fellThrough: `صفقة تقارير وقعت تجربة ${run}`,
    deposit: `عربون صفقة وقعت تجربة ${run}`,
    targetDeal: `صفقة هدف تجربة ${run}`,
    targetPayment: `دفعة هدف تجربة ${run}`,
    quotaCall: `مكالمة حصة تجربة ${run}`,
    post: `بوست تقرير تجربة ${run}`,
    postViewing: `معاينة بوست تجربة ${run}`,
    postDeal: `صفقة بوست تجربة ${run}`,
  };
  const ids = { deal: null };
  const { graphql, metadata, runJob, untilSaved, removeEventsAbout, route } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  // The eight sums over deals that did not fall through, in pounds (null when no deal has the field).
  const apiSums = async () => {
    const { deals } = await gql(`{ deals(filter: ${LIVE}) { ${Object.values(SUMS).map(sumField).join(' ')} } }`);
    return Object.fromEntries(Object.entries(SUMS).map(([title, field]) => {
      const micros = deals[sumField(field)];
      return [title, micros === null ? null : micros / 1e6];
    }));
  };
  const TEST_TARGET = '1000000';
  // MONTHLY_TARGET is set for the monthly-target step and put back by cleanup-reports.
  const target = { appId: null, saved: undefined };
  const setTarget = async (value) => {
    target.appId ??= (await metadata(OURS, '{ findManyApplications { id name } }')).findManyApplications.find((a) => a.name === 'عقارات الأمين').id;
    if (target.saved === undefined) {
      const { applicationVariables } = (await metadata(OURS, `{ findOneApplication(id: "${target.appId}") { applicationVariables { key value } } }`)).findOneApplication;
      const now = applicationVariables.find((v) => v.key === 'MONTHLY_TARGET')?.value ?? '';
      // A run killed before cleanup leaves the step's own value behind: that one goes back to empty.
      target.saved = now === TEST_TARGET ? '' : now;
    }
    await metadata(OURS, 'mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }', { k: 'MONTHLY_TARGET', v: value, a: target.appId });
    // The worker memoizes the workspace's variables for 10 s.
    await new Promise((resolve) => setTimeout(resolve, 11_000));
  };
  const count = async (plural, filter = '') => (await gql(`{ ${plural}${filter ? `(filter: ${filter})` : ''} { totalCount } }`))[plural].totalCount;
  const dealMoney = async () => {
    const summary = await runJob('deal-money');
    if (summary?.written === undefined) throw new Error(`deal-money returned ${JSON.stringify(summary)}`);
  };

  // A page of the menu, opened by its label, then reloaded so every number comes from the server.
  const openReport = async (page, label, firstTitle) => {
    await page.goto(FRONT);
    await page.getByText(label, { exact: true }).first().click();
    await page.waitForURL(/\/page\//);
    await page.reload();
    await page.getByText(firstTitle, { exact: true }).first().waitFor();
  };
  // A number widget reads as its title line then its value line.
  const widgetValues = async (page, titles) => {
    const lines = (await page.locator('body').innerText()).split('\n').map((l) => l.trim());
    return Object.fromEntries(titles.map((title) => [title, lines[lines.indexOf(title) + 1] ?? '(no widget)']));
  };
  // Waits until every number widget shows what `want` (title -> pounds) says, else names each that differs.
  const expectWidgets = async (page, want, after) => {
    let got;
    for (let i = 0; i < 20; i += 1) {
      got = await widgetValues(page, Object.keys(want));
      if (Object.entries(want).every(([title, value]) => got[title] === short(value))) return;
      await page.waitForTimeout(500);
    }
    const wrong = Object.entries(want).filter(([title, value]) => got[title] !== short(value)).map(([title, value]) => `${title} shows ${got[title]}, the API sums ${short(value)}`);
    throw new Error(`${after}: ${wrong.join('; ')}`);
  };

  const inventory = inventoryProbe({ FRONT, gql, route, untilSaved, removeEventsAbout, egp, openReport, setTarget, shot });
  const removeProbes = async () => {
    if (target.saved !== undefined) {
      await setTarget(target.saved);
      target.saved = undefined;
    }
    await inventory.cleanup();
    const remove = async (plural, Plural, names) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { name: { in: ${JSON.stringify(names)} }, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const touched = [
      ...(await remove('dealPayments', 'DealPayments', [probe.payment, probe.deposit, probe.targetPayment])),
      ...(await remove('deals', 'Deals', [probe.deal, probe.fellThrough, probe.targetDeal, probe.postDeal])),
      ...(await remove('viewings', 'Viewings', [probe.postViewing])),
      ...(await remove('calls', 'Calls', [probe.quotaCall, probe.historyCall])),
    ];
    // The probe post's leads by their fixed first names, from any run, so a step that died halfway (before or after
    // the post was picked) leaves none behind.
    const posts = await remove('posts', 'Posts', [probe.post]);
    const { people } = await gql(`{ people(filter: { name: { firstName: { in: ${JSON.stringify([...POST_LEADS, probe.history])} } }, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`);
    const liveLeads = people.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
    if (liveLeads.length) await gql(`mutation { deletePeople(filter: { id: { in: ${JSON.stringify(liveLeads)} } }) { id } }`);
    touched.push(...posts, ...people.edges.map((e) => e.node.id));
    await removeEventsAbout(touched);
    await dealMoney();
  };

  const steps = [
    {
      // الفلوس from the menu: every sum is what the API adds up over the deals that did not fall through.
      name: 'reports-money',
      async run({ page }) {
        await openReport(page, 'Money', 'Outstanding commission');
        await expectWidgets(page, await apiSums(), 'on opening الفلوس');
        for (const title of ['Outstanding commission by stage', 'Deals by payment status', 'Monthly receipts']) {
          await page.getByText(title, { exact: true }).first().waitFor();
        }
        await shot(page, 'reports-money');
      },
    },
    {
      // A 1m deal (1% a side) adds 20k owed; a 4k buyer payment moves 4k from owed to collected after a run. A
      // fell-through deal with a 50k deposit leaves العربون where it was.
      name: 'reports-money-moves',
      async run({ page }) {
        const before = await apiSums();
        ({ createDeal: { id: ids.deal } } = await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.deal)}, stage: AGREED,
          soldPrice: ${egp(1_000_000)} }) { id } }`));
        const { createDeal: { id: fellThrough } } = await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.fellThrough)},
          stage: FELL_THROUGH, soldPrice: ${egp(2_000_000)} }) { id } }`);
        await gql(`mutation { createDealPayment(data: { name: ${JSON.stringify(probe.deposit)}, dealId: "${fellThrough}", purpose: DEPOSIT,
          amount: ${egp(50_000)}, paidAt: "${new Date().toISOString()}" }) { id } }`);
        await dealMoney();
        const priced = await apiSums();
        const plus = (title, by) => (before[title] ?? 0) + by;
        if (priced['Outstanding commission'] !== plus('Outstanding commission', 20_000) || priced['Deposit'] !== before['Deposit']) {
          throw new Error(`after the probe deals the API sums owed ${priced['Outstanding commission']} and deposits ${priced['Deposit']}; expected ${plus('Outstanding commission', 20_000)} and ${before['Deposit']}`);
        }
        await openReport(page, 'Money', 'Outstanding commission');
        await expectWidgets(page, priced, 'after a 1m deal and a fell-through deal with a deposit');

        await gql(`mutation { createDealPayment(data: { name: ${JSON.stringify(probe.payment)}, dealId: "${ids.deal}", purpose: BUYER_COMMISSION,
          amount: ${egp(4_000)}, paidAt: "${new Date().toISOString()}" }) { id } }`);
        await dealMoney();
        const paid = await apiSums();
        if (paid['Outstanding commission'] !== priced['Outstanding commission'] - 4_000 || paid['Collected from buyers'] !== (priced['Collected from buyers'] ?? 0) + 4_000) {
          throw new Error(`after a 4k payment the API sums owed ${paid['Outstanding commission']} and collected ${paid['Collected from buyers']}`);
        }
        await openReport(page, 'Money', 'Outstanding commission');
        await expectWidgets(page, paid, 'after a 4k buyer payment and a run');
        await shot(page, 'reports-money-moves');
      },
    },
    {
      // القمع from the menu: all calls and viewings done are the API's counts; every chart is there.
      name: 'reports-funnel',
      async run({ page }) {
        await openReport(page, 'Funnel', 'All calls');
        await expectWidgets(page, { 'All calls': await count('calls'), 'Completed viewings': await count('viewings', '{ status: { eq: DONE } }') }, 'on opening Funnel');
        for (const title of ['Buyers by stage', 'Sellers by stage', 'Calls by outcome', 'Viewings by status', 'Demand by area', 'Properties by area']) {
          await page.getByText(title, { exact: true }).first().waitFor();
        }
        await shot(page, 'reports-funnel');
        // Supply and demand per area name the area, not its id. Twenty cuts an axis label to a few letters and
        // "...", so a label reads as the start of the name.
        const { properties } = await gql('{ properties(filter: { areaId: { is: NOT_NULL } }, first: 1) { edges { node { area { name } } } } }');
        const area = properties.edges[0]?.node.area.name;
        if (!area) throw new Error('the seed has no property with an area');
        await page.getByText('Properties by area', { exact: true }).first().scrollIntoViewIfNeeded();
        let labels = [];
        for (let i = 0; i < 30 && !labels.some((l) => area.startsWith(l)); i += 1) {
          await page.waitForTimeout(500);
          labels = (await page.locator('svg text').allTextContents()).map((t) => t.trim().replace(/\.\.\.$/, '')).filter((t) => t.length > 2);
        }
        if (labels.some((l) => /^[0-9a-f]{6}/.test(l))) throw new Error(`an area chart labels a bar with an id: ${labels.join(', ')}`);
        if (!labels.some((l) => area.startsWith(l))) throw new Error(`no chart label starts the area name ${area}: ${labels.join(', ')}`);
        await shot(page, 'reports-funnel-areas');
      },
    },
    {
      name: 'reports-funnel-sample',
      async run() {
        const hala = 'a1a00000-0000-4000-8000-000006000004';
        const salma = sampleId('buyer-history', 'landBuyer');
        const sale = 'a1a00000-0000-4000-8000-000013000001';
        const { opsEvents, calls, viewings, deals, dealPayments } = await gql(`{
          opsEvents(filter: { subjectId: { eq: "${hala}" }, eventType: { eq: "crm.lead.stage_changed" } }) {
            edges { node { personId occurredAt payload } }
          }
          calls(filter: { id: { eq: "a1a00000-0000-4000-8000-000015000001" } }) { edges { node { id personId calledAt } } }
          viewings(filter: { id: { in: ["a1a00000-0000-4000-8000-000009000001", "a1a00000-0000-4000-8000-000009000002"] } }) {
            edges { node { id buyerId startsAt createdAt status feeCallId listingId mode } }
          }
          deals(filter: { id: { eq: "${sale}" } }) { edges { node { buyerId buyer { name { firstName } } stage listingId } } }
          dealPayments(filter: { dealId: { eq: "${sale}" } }) { edges { node { purpose amount { amountMicros currencyCode } } } }
        }`);
        const qualified = opsEvents.edges.map(({ node }) => node).filter(({ payload }) => payload?.side === 'buyer' && payload.to === 'QUALIFIED');
        assert.equal(qualified.length, 1, 'Hala must have one recorded qualification');
        const [event] = qualified;
        assert.equal(event.personId, hala);
        assert.equal(event.payload.v, 1);
        assert.equal(event.payload.from, 'STARTED');
        const call = calls.edges[0].node;
        const flat = viewings.edges.find(({ node }) => node.id === 'a1a00000-0000-4000-8000-000009000001')?.node;
        const video = viewings.edges.find(({ node }) => node.id === 'a1a00000-0000-4000-8000-000009000002')?.node;
        assert.equal(flat?.status, 'DONE');
        assert.equal(video?.status, 'BOOKED');
        assert.equal(video.mode, 'VIDEO');
        assert.equal(call.personId, hala);
        assert.equal(flat.feeCallId, call.id);
        assert.equal(flat.buyerId, hala);
        assert.ok(Date.parse(call.calledAt) < Date.parse(event.occurredAt) && Date.parse(event.occurredAt) < Date.parse(flat.startsAt));
        assert.equal(video.buyerId, salma);
        assert.ok(Date.parse(video.startsAt) > Date.parse(video.createdAt));
        const deal = deals.edges[0].node;
        assert.equal(deal.buyerId, salma);
        assert.equal(deal.buyer.name.firstName, 'سلمى');
        assert.equal(deal.stage, 'CLOSED');
        assert.equal(deal.listingId, video.listingId);
        const payments = dealPayments.edges.map(({ node }) => [node.purpose, Number(node.amount.amountMicros) / 1e6, node.amount.currencyCode]);
        assert.deepEqual(payments.sort(), [['BUYER_COMMISSION', 10_000, 'EGP'], ['DEPOSIT', 100_000, 'EGP'], ['SELLER_COMMISSION', 30_000, 'EGP']]);
      },
    },
    {
      name: 'reports-funnel-rates',
      async run({ page }) {
        const percentOf = (n, total) => {
          if (!total) return '–';
          if (n > 0 && 100 * n < total) return '<1%';
          if (n < total && 100 * n > 99 * total) return '>99%';
          return Math.round(100 * n / total) + '%';
        };
        const row = page.getByTestId('funnel-rate-buyer-STARTED');
        const readStep = async () => {
          const [advanced, reached] = (await row.locator(':scope > bdi').innerText()).split('/').map(Number);
          const percent = await row.locator(':scope > span').last().innerText();
          assert.equal(percent, percentOf(advanced, reached));
          return { advanced, reached };
        };
        await openReport(page, 'Funnel', 'All calls');
        await page.getByTestId('buyer-history-coverage').waitFor();
        const before = await readStep();
        const calls = page.getByTestId('funnel-rates-close').getByRole('heading');
        const callText = await calls.innerText();
        const initial = callText.match(/([<>]?\d+%) · (\d+) booked out of (\d+) decided calls/);
        if (!initial) assert.equal(callText, 'Call booking rate · No decided calls. Rate unavailable.');
        const won = Number(initial?.[2] ?? 0);
        const decided = Number(initial?.[3] ?? 0);
        if (decided) assert.equal(initial[1], percentOf(won, decided));

        const { createPerson: buyer } = await gql(`mutation { createPerson(data: {
          name: { firstName: "${probe.history}", lastName: "تجربة" }, leadSource: SIGN }) { id } }`);
        const events = [];
        await page.goto(`${FRONT}/object/person/${buyer.id}`);
        await page.getByText('Client', { exact: true }).filter({ visible: true }).first().click();
        const field = page.locator('[id^="fields-"][id$="-buyerStage"]').first();
        const changes = [['Contacted', 'STARTED'], ['Qualified', 'QUALIFIED'], ['Lost', 'LOST'], ['Qualified', 'QUALIFIED']];
        for (const [label, stage] of changes) {
          await field.scrollIntoViewIfNeeded();
          const box = await field.boundingBox();
          await page.mouse.move(box.x + 40, box.y + box.height / 2);
          await page.waitForTimeout(300);
          await page.mouse.click(box.x + 40, box.y + box.height / 2);
          await page.getByRole('listbox').getByText(label, { exact: true }).click();
          await page.getByRole('listbox').waitFor({ state: 'hidden' });
          await untilSaved('people', buyer.id, 'buyerStage', { buyerStage: stage });
          const rows = await untilServer('one dated stage change per save', async () => {
            const { opsEvents } = await gql(`{ opsEvents(filter: { subjectId: { eq: "${buyer.id}" },
              eventType: { eq: "crm.lead.stage_changed" } }, orderBy: [{ occurredAt: AscNullsLast }]) {
              edges { node { id occurredAt payload } } } }`);
            return opsEvents.edges.map(({ node }) => node);
          }, (rows) => rows.length === events.length + 1);
          const event = rows.at(-1);
          assert.equal(event.payload.to, stage);
          assert.equal(event.payload.from, events.at(-1)?.payload.to ?? null);
          assert.ok(Number.isFinite(Date.parse(event.occurredAt)));
          events.push(event);
        }
        await gql(`mutation { createCall(data: { name: "${probe.historyCall}", personId: "${buyer.id}",
          calledAt: "${new Date().toISOString()}", outcome: NOT_INTERESTED, channel: PHONE }) { id } }`);
        await openReport(page, 'Funnel', 'All calls');
        for (let attempt = 0; attempt < 2; attempt++) {
          if (attempt) await page.reload();
          assert.deepEqual(await readStep(), { advanced: before.advanced + 1, reached: before.reached + 1 });
          assert.equal(await calls.innerText(), `Call booking rate · ${percentOf(won, decided + 1)} · ${won} booked out of ${decided + 1} decided calls`);
          await page.getByTestId('buyer-history-select').selectOption(buyer.id);
          const panel = page.getByTestId('buyer-history-' + buyer.id);
          await panel.waitFor();
          const links = panel.locator('[data-testid^="buyer-history-stage-"]');
          assert.deepEqual(await links.evaluateAll((nodes) => nodes.map((node) => node.dataset.testid)),
            events.map(({ id }) => 'buyer-history-stage-' + id));
          assert.equal(await links.last().getAttribute('href'), '/object/person/' + buyer.id);
        }
        await shot(page, 'reports-funnel-rates');
      },
    },
    {
      // الهدف الشهري on الفلوس, with MONTHLY_TARGET set: the collected line is this Cairo month's commission
      // payments and the deals row its live deals, both counted through the API by the same month bounds.
      name: 'reports-monthly-target',
      async run({ page }) {
        // A deal agreed now with a commission payment made now, so both numbers have something of this month to
        // count whatever else the stack holds.
        const { createDeal: { id: dealId } } = await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.targetDeal)}, stage: AGREED,
          soldPrice: ${egp(1_000_000)}, agreedAt: "${new Date().toISOString()}" }) { id } }`);
        await gql(`mutation { createDealPayment(data: { name: ${JSON.stringify(probe.targetPayment)}, dealId: "${dealId}", purpose: SELLER_COMMISSION,
          amount: ${egp(12_345)}, paidAt: "${new Date().toISOString()}" }) { id } }`);
        // The probe's expected commission is written by deal-money; settle it before the page and the API both read it.
        await dealMoney();
        await setTarget(TEST_TARGET);
        const { start, end } = cairoMonth(new Date());
        const range = (field) => `and: [{ ${field}: { gte: "${start}" } }, { ${field}: { lt: "${end}" } }]`;
        const { dealPayments } = await gql(`{ dealPayments(filter: { ${range('paidAt')}, purpose: { in: [BUYER_COMMISSION, SELLER_COMMISSION] } }) { sumAmountAmountMicros } }`);
        const collected = Math.round((dealPayments.sumAmountAmountMicros ?? 0) / 1e6);
        const deals = await count('deals', `{ ${range('agreedAt')}, stage: { neq: FELL_THROUGH } }`);
        if (collected < 12_345 || deals < 1) throw new Error(`the API misses the probe: ${collected} collected and ${deals} deals this month`);

        await openReport(page, 'Money', 'Outstanding commission');
        await page.getByTestId('monthly-target').scrollIntoViewIfNeeded();
        const headline = `Collected ${collected.toLocaleString('en-US')} EGP of 1,000,000 EGP (${Math.round((collected / 1_000_000) * 100)}%)`;
        await page.getByTestId('monthly-target-headline').getByText(headline).waitFor({ timeout: 15_000 }).catch(async () => {
          throw new Error(`the headline reads ${JSON.stringify(await page.getByTestId('monthly-target').innerText())}; the API gives ${headline}`);
        });
        const cells = (await page.getByTestId('monthly-target-deals').locator(':scope > span, :scope > bdi').allInnerTexts()).map((t) => t.trim());
        if (cells[1] !== String(deals)) throw new Error(`صفقات اتفقنا عليها reads ${cells[1]}; the API counts ${deals} live deals agreed this month`);
        // شهر بشهر: this month's row is newest, and reads the same deals, their expected commission and collected.
        const { deals: sums } = await gql(`{ deals(filter: { ${range('agreedAt')}, stage: { neq: FELL_THROUGH } }) { sumBuyerExpectedAmountMicros sumSellerExpectedAmountMicros } }`);
        const expected = Math.round(((sums.sumBuyerExpectedAmountMicros ?? 0) + (sums.sumSellerExpectedAmountMicros ?? 0)) / 1e6);
        const rows = page.getByTestId('monthly-target-months').locator('tbody tr');
        const first = (await rows.first().locator('td').allInnerTexts()).map((t) => t.trim());
        const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(new Date());
        const want = [thisMonth, String(deals), `${expected.toLocaleString('en-US')} EGP`, `${collected.toLocaleString('en-US')} EGP`];
        if (first.join('|') !== want.join('|')) {
          throw new Error(`شهر بشهر's first row reads ${JSON.stringify(first)}; the API gives ${JSON.stringify(want)}`);
        }
        assert.ok((await page.getByTestId('monthly-target').innerText()).includes('Installed → Al-Amin Real Estate → Settings →'));
        const openCollections = async () => {
          await page.getByTestId('monthly-target-collections').click();
          const row = page.getByTestId('collection-deal-' + dealId);
          await row.getByText(probe.targetDeal, { exact: true }).waitFor();
          return row;
        };
        const row = await openCollections();
        assert.match(await row.innerText(), /Due date unknown.*10,000 EGP/);
        assert.match(await row.locator('a[href*="/object/dealPayment/"]').innerText(), /12,345 EGP/);
        const due = new Date(Date.now() + 35 * 86400000).toISOString().slice(0, 10);
        const edit = 'collection-due-' + dealId;
        await page.getByTestId(edit).click();
        await page.getByTestId(edit + '-input').fill(due);
        await page.getByTestId(edit + '-save').click();
        await row.getByText(due, { exact: true }).waitFor();
        await page.reload();
        const restored = await openCollections();
        assert.match(await restored.innerText(), /Upcoming.*10,000 EGP/);
        assert.ok((await restored.innerText()).includes(due));
        await shot(page, 'reports-monthly-target');
      },
    },
    {
      // حصة النهارده on اليوم (#74), with MONTHLY_TARGET still set by the step before: the headline is what the
      // month still misses of the target, and the booked row's count is today's booked calls (Cairo day), both
      // as the API counts them after a probe call booked now.
      name: 'reports-today-quota',
      async run({ page }) {
        await setTarget(TEST_TARGET);
        await gql(`mutation { createCall(data: { name: ${JSON.stringify(probe.quotaCall)}, calledAt: "${new Date().toISOString()}", outcome: BOOKED, channel: PHONE }) { id } }`);
        const month = cairoMonth(new Date());
        const day = cairoDay(new Date());
        const range = ({ start, end }, field) => `and: [{ ${field}: { gte: "${start}" } }, { ${field}: { lt: "${end}" } }]`;
        const { dealPayments } = await gql(`{ dealPayments(filter: { ${range(month, 'paidAt')}, purpose: { in: [BUYER_COMMISSION, SELLER_COMMISSION] } }) { sumAmountAmountMicros } }`);
        const collected = Math.round((dealPayments.sumAmountAmountMicros ?? 0) / 1e6);
        const bookedToday = await count('calls', `{ ${range(day, 'calledAt')}, outcome: { eq: BOOKED } }`);
        if (bookedToday < 1) throw new Error('the API misses the probe call booked now');
        const headline = collected >= 1_000_000 ? 'Monthly target reached' : `${(1_000_000 - collected).toLocaleString('en-US')} EGP left to reach the monthly target`;

        await page.goto(FRONT);
        await page.getByText('Today', { exact: true }).first().click();
        await page.waitForURL(/\/page\//);
        await page.reload();
        await page.getByTestId('today-quota-headline').getByText(headline).waitFor({ timeout: 20_000 }).catch(async () => {
          throw new Error(`حصة النهارده reads ${JSON.stringify(await page.getByTestId('today-quota').innerText())}; the API gives ${headline}`);
        });
        // "<done>" or "<done> من <needed>", read whole so 1 can't pass on 11.
        const cells = (await page.getByTestId('today-quota-booked').locator('span').allInnerTexts()).map((t) => t.trim());
        if (cells[1].split(' of ')[0] !== String(bookedToday)) {
          throw new Error(`مواعيد تتحجز النهارده reads ${JSON.stringify(cells)}; the API counts ${bookedToday} booked calls today`);
        }
        await shot(page, 'reports-today-quota');
      },
    },
    {
      // الإعلانات والبوستات on القمع: a probe post with two leads (one from an ad, replied to, with a viewing done and a
      // live deal; one untouched, its جه من بوست picked on its العميل tab) reads 2 came, 1 replied, 1 viewed, 1 deal,
      // tagged إعلان.
      name: 'reports-post-report',
      async run({ page }) {
        const { createPost: { id: postId } } = await gql(`mutation { createPost(data: { name: ${JSON.stringify(probe.post)}, channel: INSTAGRAM }) { id } }`);
        const person = async (first, extra) => (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(first)}, lastName: "${run}" }
          ${extra} }) { id } }`)).createPerson.id;
        const warm = await person(POST_LEADS[0], `, sourcePostId: "${postId}", leadSource: AD, firstReplyAt: "${new Date().toISOString()}"`);
        const quiet = await person(POST_LEADS[1], '');
        await gql(`mutation { createViewing(data: { name: ${JSON.stringify(probe.postViewing)}, buyerId: "${warm}", status: DONE, startsAt: "${new Date().toISOString()}" }) { id } }`);
        await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.postDeal)}, stage: AGREED, buyerId: "${warm}" }) { id } }`);

        // The way a person links a lead: the جه من بوست card on the lead's العميل tab, picked by the post's name.
        await page.goto(`${FRONT}/object/person/${quiet}`);
        await page.reload();
        await page.locator('a[data-testid^="tab-"]', { hasText: 'Client' }).first().click();
        await page.getByText('Source post', { exact: true }).first().waitFor();
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-sourcePost:"]').first().click();
        await page.keyboard.type(probe.post);
        await page.getByRole('listbox').getByText(probe.post, { exact: true }).click();
        await untilSaved('people', quiet, 'sourcePostId', { sourcePostId: postId });
        // The post's own page lists the person picked on it.
        await page.goto(`${FRONT}/object/post/${postId}`);
        await page.reload();
        await page.getByText('Clients referred', { exact: true }).first().waitFor();
        await page.getByText(`${POST_LEADS[1]} ${run}`).first().waitFor({ timeout: 15_000 }).catch(() => {
          throw new Error('the post page\'s العملاء اللي جم منه card does not list the lead picked on it');
        });

        await openReport(page, 'Funnel', 'All calls');
        const row = page.getByTestId(`post-report-${postId}`);
        await row.scrollIntoViewIfNeeded({ timeout: 15_000 }).catch(async () => {
          throw new Error(`no row for the probe post (more than 20 posts outranking it would hide it); the widget reads ${JSON.stringify(await page.getByTestId('post-report').innerText())}`);
        });
        const cells = (await row.locator(':scope > span').allInnerTexts()).map((t) => t.trim());
        if (!cells[0].includes(probe.post) || !cells[0].includes('Ad') || cells.slice(1).join(' ') !== '2 1 1 1') {
          throw new Error(`the probe post's row reads ${JSON.stringify(cells)}; expected its name tagged إعلان and 2 1 1 1`);
        }
        await shot(page, 'reports-post-report');
      },
    },
    {
      name: 'reports-release-plan',
      async run({ page }) {
        const before = await route('/monthly-target');
        assert.equal(before.release.accepted, null, 'Use a disposable workspace with no accepted plan');
        const target = before.report.collected + 60_000;
        await setTarget(String(target));
        await openReport(page, 'Money', 'Outstanding commission');
        const control = (id) => page.getByTestId('release-' + id);
        const result = async (step, value) => {
          const field = control('result-' + step);
          await field.filter({ hasText: new RegExp('^' + value + '$') }).waitFor();
        };
        await control('plan').scrollIntoViewIfNeeded();
        for (const [field, value] of Object.entries({
          pipeline: '0', other: '0', commission: '30000', close: '10', held: '30',
          qualified: '2', viewers: '500', yield: '3', capacity: '3', lag: '0',
        })) await control(field).fill(value);
        for (const [step, value] of Object.entries({ deals: 2, held: 20, qualified: 67, releases: 7, shoots: 3 })) {
          await result(step, value);
        }
        await control('math').press('Enter');
        await control('math-detail').waitFor();
        const calendar = await control('calendar').innerText();
        await control('viewers').fill('1000');
        await result('releases', 4);
        await result('shoots', 2);
        assert.notEqual(await control('calendar').innerText(), calendar);
        await control('capacity').fill('0');
        await control('shortfall').waitFor();
        await control('pipeline').fill('40000');
        await control('other').fill('20000');
        await result('shoots', 0);
        const after = await route('/monthly-target');
        assert.equal(after.release.revision, before.release.revision);
        await shot(page, 'reports-release-plan');
      },
    },
    inventory.step,
    {
      name: 'cleanup-reports',
      async run() {
        await removeProbes();
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = {
  name: 'reports', order: 140, steps: reportsSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/jobs/{release-plan,accepted-release}.ts', why: 'weekly plan and shared acceptance' },
    { glob: 'packages/twenty-apps/alameen/src/front-components/release-plan.tsx', why: 'marketing worksheet on Money' },
    { glob: 'packages/twenty-apps/alameen/src/vivia/update-guards.ts', why: 'guards accepted plan revisions' },
    { glob: 'packages/twenty-apps/alameen/src/page-layouts/release-plan-record-page.page-layout.ts', why: 'plan record layout' },
    { glob: 'packages/twenty-apps/alameen/src/objects/release-plan.object.ts', why: 'accepted monthly plans' },
  ],
};
