import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';

import { appUid } from '../../../alameen/dev/app-id.mjs';
import { OURS, workspaceApi } from './api.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';
import { mediaRevisionSteps } from './media-revisions.mjs';

const releases = '/marketing-releases';
const house = 'a1a00000-0000-4000-8000-000003000002';
const egp = (amount) => ({ amountMicros: amount * 1e6, currencyCode: 'EGP' });
const filter = (ids) => `{ id: { in: ${JSON.stringify(ids)} } }`;

async function confirm({ route, campaignId }, label) {
  const send = async (action, fields = {}) => {
    const reply = await route(releases, { campaignId, action, ...fields }, 'owner');
    assert.ok(reply.ok, action + ': ' + reply.reason);
    return reply.calendars[0];
  };
  const slot = {
    channel: 'FACEBOOK_PAGE', account: 'test-page-268', format: 'REEL', photoId: null,
    copy: 'شقة وسط البلد ' + label + '\nالسعر المعلن: 1800000 جنيه',
    cairo: new Date(Date.now() + 86400000).toISOString().slice(0, 10) + 'T12:00',
  };
  const before = await send('list');
  let calendar = await send('save', { revision: before.revision, slot });
  const { id, version } = calendar.entries.find((row) => !before.entries.some((old) => old.id === row.id));
  for (const action of ['approve', 'simulate', 'reconcile']) {
    calendar = await send(action, { id, version, revision: calendar.revision });
  }
  const entry = calendar.entries.find((row) => row.id === id);
  assert.equal(entry.status, 'CONFIRMED');
  assert.equal(entry.receipt.publisher, 'postiz-test');
  assert.equal(entry.receipt.listingId, SAMPLE_LISTING);
  return entry.receipt;
}

async function seedCompletedWindow({ campaignId, keyApp, approvalKey, gql }, receipts, add) {
  const seal = (parts) => {
    const json = JSON.stringify(parts, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value);
    return createHmac('sha256', approvalKey).update(json).digest('hex');
  };
  const day = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
  const at = (hour) => day + 'T' + hour + ':00:00.000Z';
  const { listings, marketingCampaign } = await gql(`{
    listings(filter: ${filter([SAMPLE_LISTING, house])}) { edges { node { id propertyId } } }
    marketingCampaign(filter: { id: { eq: "${campaignId}" } }) { releasePlan releaseRevision }
  }`);
  const property = (id) => listings.edges.find(({ node }) => node.id === id).node.propertyId;
  const listingId = SAMPLE_LISTING;
  const propertyId = property(listingId);
  const { releasePlan, releaseRevision } = marketingCampaign;
  const threads = [], people = [], qualifications = [], viewings = [];
  const label = 'تجربة ' + campaignId.slice(0, 8);
  const cuts = receipts.map(({ version }, index) => {
    const item = releasePlan.entries.find((row) => row.approval.source.version === version);
    const { source, outcome } = item.approval;
    outcome.receipt.acceptedAt = at('08');
    item.approval.seal = seal(['delivery', keyApp, item.id, item.generation, item.slot, source, outcome]);
    const receipt = { ...source, ...outcome.receipt };
    const acceptance = releasePlan.acceptances.find((row) => row.version === version);
    acceptance.acceptedAt = receipt.acceptedAt;
    acceptance.seal = seal(['postiz-test', source, receipt]);
    const buyers = [], held = [];
    const qualified = index ? 19 : 8;
    for (let i = 0; i < qualified; i++) {
      const conversationId = randomUUID();
      const buyerId = appUid(JSON.stringify(['marketing-buyer', campaignId, version, conversationId]));
      const name = label + ' ' + (index ? 'B' : 'A') + (i + 1);
      buyers.push(buyerId);
      people.push({ id: buyerId, name: { firstName: 'مشتري', lastName: name }, buyerStage: 'QUALIFIED', createdAt: at('09') });
      const turn = { messageId: randomUUID(), words: 'بكام؟', receivedAt: at('09'),
        reply: 'السعر المطلوب ١٬٨٠٠٬٠٠٠ جنيه.', repliedAt: at('10') };
      const thread = { receipt, buyerId, conversationId, status: 'ANSWERED', turns: [turn] };
      threads.push(thread);
      qualifications.push({ id: randomUUID(), name, subjectId: buyerId, personId: buyerId, subjectObject: 'person',
        module: 'crm', eventType: 'crm.lead.stage_changed', version: 1, occurredAt: at('11'),
        payload: { v: 1, name, side: 'buyer', from: 'STARTED', to: 'QUALIFIED' } });
      if (i < (index ? 6 : 1)) {
        const id = appUid('marketing-viewing.' + buyerId);
        held.push(id);
        Object.assign(thread, { status: 'BOOKED', viewingId: id });
        viewings.push({ id, name, buyerId, propertyId, listingId, status: 'DONE', startsAt: at('12'), createdAt: at('12') });
      }
    }
    return { receipt, buyers, held, views: index ? 8000 : 50000 };
  });
  const [, b] = cuts;
  const deal = { id: randomUUID(), name: label, buyerId: b.buyers[0], propertyId, listingId,
    soldPrice: egp(1800000), stage: 'CLOSED', agreedAt: at('14') };
  const payment = { id: randomUUID(), name: label, dealId: deal.id, amount: egp(4000),
    paidAt: at('15'), purpose: 'BUYER_COMMISSION' };
  await add('People', 'Person', people);
  await add('OpsEvents', 'OpsEvent', qualifications);
  await add('Viewings', 'Viewing', viewings);
  await add('Deals', 'Deal', [deal]);
  await add('DealPayments', 'DealPayment', [payment]);
  const save = async (plan, revision) => {
    plan.inbox = { threads, seal: seal(['marketing-inbox', keyApp, campaignId, threads]) };
    await gql('mutation($id:UUID!, $data:MarketingCampaignUpdateInput!) { updateMarketingCampaign(id:$id,data:$data) { id } }',
      { id: campaignId, data: { releasePlan: plan, releaseRevision: revision + 1 } });
  };
  await save(releasePlan, releaseRevision);
  const addNoise = async () => {
    const missed = b.buyers[6];
    const viewingId = appUid('marketing-viewing.' + missed);
    await add('Viewings', 'Viewing', [
      { id: randomUUID(), name: label, buyerId: b.buyers[0], listingId: house, propertyId: property(house), status: 'DONE', startsAt: at('13') },
      { id: randomUUID(), name: label, buyerId: b.buyers[0], listingId, propertyId, status: 'DONE', startsAt: at('13') },
      { id: viewingId, name: label, buyerId: missed, listingId, propertyId, status: 'NO_SHOW', startsAt: at('12') },
    ]);
    await add('OpsEvents', 'OpsEvent', [{ ...qualifications.find((row) => row.subjectId === b.buyers[0]), id: randomUUID() }]);
    await add('Deals', 'Deal', [{ ...deal, id: randomUUID(), buyerId: b.buyers[1], stage: 'AGREED' }]);
    Object.assign(threads.find((thread) => thread.buyerId === missed), { status: 'BOOKED', viewingId });
    const { marketingCampaign: latest } = await gql(`{ marketingCampaign(filter:{id:{eq:"${campaignId}"}}) { releasePlan releaseRevision } }`);
    await save(latest.releasePlan, latest.releaseRevision);
  };
  return { cuts, deal, payment, addNoise };
}

async function exercise({ owner, partner, campaignId, route, record, shot }, { cuts, deal, payment, addNoise }) {
  const [, b] = cuts;
  const startsOn = b.receipt.acceptedAt.slice(0, 10);
  const endsOn = new Date(Date.parse(startsOn) + 29 * 86400000).toISOString().slice(0, 10);
  const query = { action: 'results', campaignId, startsOn, endsOn };
  const read = async () => {
    const response = await route(releases, query, 'owner');
    assert.ok(response.ok, response.reason);
    return response.results;
  };
  for (const seat of ['agent', 'outsider']) {
    assert.equal((await route(releases, query, seat)).reason, 'forbidden');
  }
  const cutOf = (report, cut) => report.cuts.find((row) => row.cutId === cut.receipt.cutId);
  const field = (id) => owner.getByTestId(id);
  const prefix = (cut) => 'cut-' + cut.receipt.version;
  const open = async (page) => {
    await page.goto(record);
    await page.getByTestId('cut-results-' + campaignId).press('Enter');
    await page.getByTestId(prefix(b)).waitFor();
    assert.equal(await page.getByTestId('cuts-startsOn').inputValue(), startsOn);
    assert.equal(await page.getByTestId('cuts-endsOn').inputValue(), endsOn);
  };
  const submit = async (button) => {
    const control = field(button).and(owner.locator(':enabled'));
    await control.focus();
    await control.and(owner.locator(':focus')).waitFor();
    const saved = owner.waitForResponse((response) => new URL(response.url()).pathname.endsWith(releases)
      && response.request().method() === 'POST' && response.request().postDataJSON()?.action === 'metrics');
    await owner.keyboard.press('Enter');
    const reply = await (await saved).json();
    assert.ok(reply.ok, reply.reason);
  };
  const metrics = (cut) => ({ source: 'Page test ' + cut.views, views: cut.views,
    watchSeconds: cut.views * 3, retention: 45, engagements: cut === b ? 97 : 0 });
  const report = await read();
  assert.equal(report.cuts.length, 2);
  assert.equal(report.immature, false);
  await open(owner);
  for (const cut of cuts) {
    assert.equal(cutOf(report, cut).posts[0].observation, undefined);
    await field(prefix(cut) + '-edit').press('Enter');
    const other = cut === b ? cuts[0] : b;
    await field(prefix(other) + '-edit').and(owner.locator(':disabled')).waitFor();
    for (const [key, value] of Object.entries(metrics(cut))) await field('metrics-' + key).fill(String(value));
    await submit('metrics-save');
    await field(prefix(cut)).filter({ hasText: metrics(cut).source }).waitFor();
  }
  const check = async () => {
    const result = await read();
    assert.equal(result.unknown, 0);
    for (const cut of cuts) {
      const { paths, posts } = cutOf(result, cut);
      assert.deepEqual(posts[0].observation.metrics, metrics(cut));
      const rows = (step) => paths.flatMap((path) => path.records[step]);
      assert.deepEqual(new Set(paths.map((path) => path.buyerId)), new Set(cut.buyers));
      for (const step of ['enquiries', 'replies', 'qualified']) assert.equal(rows(step).length, cut.buyers.length);
      assert.deepEqual(rows('held').map((row) => row.id).sort(), [...cut.held].sort());
      assert.deepEqual(rows('closed').map((row) => row.id), cut === b ? [deal.id] : []);
      assert.deepEqual(rows('commission').map((row) => [row.id, row.amount]), cut === b ? [[payment.id, payment.amount.amountMicros]] : []);
    }
  };
  await check();
  await addNoise();
  await check();
  for (const page of [owner, partner]) {
    await open(page);
    for (const cut of cuts) {
      const row = page.getByTestId(prefix(cut));
      assert.equal(await row.evaluate((node) => getComputedStyle(node).direction), 'rtl');
      await row.filter({ hasText: metrics(cut).source }).waitFor();
      const { views, watchSeconds, retention, engagements } = metrics(cut);
      const expected = { views, watchSeconds, retention, engagements, qualified: cut.buyers.length,
        held: cut.held.length, closed: cut === b ? 1 : 0, ...(cut === b && { commission: 4000 }) };
      const observed = {};
      for (const key of Object.keys(expected)) {
        const text = await page.getByTestId(prefix(cut) + '-' + key).locator('strong').innerText();
        assert.ok(text.trim(), key);
        observed[key] = Number(text.replace(/[٬,]/g, '').replace(/[٠-٩]/g, (digit) => digit.charCodeAt(0) - 1632));
      }
      assert.deepEqual(observed, expected);
      console.log('    ', page === owner ? 'Owner' : 'Partner', cut === b ? 'B' : 'A', startsOn, endsOn, observed);
    }
  }
  await shot(owner, 'cut-results');
  const linked = async (type, id) => {
    const popup = owner.context().waitForEvent('page');
    await field('cut-record-' + id).click();
    const tab = await popup;
    try {
      await tab.waitForURL('**/object/' + type + '/' + id + '**');
      await tab.getByText(deal.name, { exact: false }).first().waitFor();
      await shot(tab, 'cut-results-' + type);
    } finally {
      await tab.close();
    }
    assert.equal(owner.url().split('#')[0], record);
    await field('cut-record-' + id).waitFor();
  };
  await field(prefix(b) + '-held').press('Enter');
  for (const id of b.held) await field('cut-record-' + id).waitFor();
  const rendered = await field(prefix(b) + '-records').locator('[data-testid^=cut-record-]').evaluateAll(
    (nodes) => nodes.map((node) => node.dataset.testid.slice('cut-record-'.length)));
  assert.deepEqual(rendered.sort(), [...b.held].sort());
  console.log('     B held viewing IDs', rendered);
  await shot(owner, 'cut-results-held');
  await linked('viewing', b.held[0]);
  await field(prefix(b) + '-closed').press('Enter');
  await linked('deal', deal.id);
  const edit = field(prefix(b) + '-edit');
  await edit.press('Enter');
  await field('metrics-source').fill('');
  await field('metrics-source').press('Escape');
  await edit.waitFor();
  await edit.press('Enter');
  assert.equal(await field('metrics-source').inputValue(), metrics(b).source);
  await submit('metrics-remove');
  const missing = await read();
  assert.equal(cutOf(missing, b).posts[0].observation, undefined);
  assert.equal(cutOf(missing, cuts[0]).posts[0].observation.metrics.views, 50000);
  await open(owner);
  await field(prefix(b) + '-views').filter({ hasText: 'غير متاح' }).waitFor();
  await shot(owner, 'cut-results-missing');
}

async function verify(env, context, check) {
  const { gql, metadata, keyApp, approveSecond } = context;
  const { removeEventsAbout } = workspaceApi(env);
  const sink = (value) => metadata(OURS,
    'mutation($v:String!, $a:UUID!) { updateOneApplicationVariable(key:"RELEASE_TEST_SINK", value:$v, applicationId:$a) }',
    { v: value, a: keyApp });
  const disconnected = async () => {
    const { findOneApplication } = await metadata(OURS, `{ findOneApplication(id:"${keyApp}") { applicationVariables { key value } } }`);
    const provider = findOneApplication.applicationVariables.find((v) => v.key === 'RELEASE_TEST_SINK');
    assert.ok(provider && !provider.value, 'Use a disposable workspace with an empty release sink');
  };
  const ids = { DealPayments: [], Deals: [], Viewings: [], OpsEvents: [], People: [] };
  const add = async (plural, type, rows) => {
    ids[plural].push(...rows.map((row) => row.id));
    const result = await gql(`mutation($data:[${type}CreateInput!]!) { create${plural}(data:$data) { id } }`, { data: rows });
    assert.equal(result['create' + plural].length, rows.length);
  };
  await disconnected();
  try {
    await sink('recovery');
    const a = await confirm(context, 'A');
    await approveSecond();
    const b = await confirm(context, 'B');
    for (const key of ['version', 'cutId', 'sha256', 'exportId', 'id']) assert.notEqual(a[key], b[key]);
    await check(context, await seedCompletedWindow(context, [a, b], add));
  } finally {
    await sink('');
    const checks = [];
    for (const [plural, values] of Object.entries(ids)) {
      if (!values.length) continue;
      await gql(`mutation { delete${plural}(filter:${filter(values)}) { id } }`);
      checks.push(`${plural[0].toLowerCase() + plural.slice(1)}(filter:${filter(values)}) { totalCount }`);
    }
    await removeEventsAbout(Object.values(ids).flat());
    if (checks.length) {
      const remaining = await gql('{ ' + checks.join(' ') + ' }');
      for (const row of Object.values(remaining)) assert.equal(row.totalCount, 0);
    }
    await disconnected();
  }
}

export const withCompletedCuts = (env, check) => mediaRevisionSteps(env, (context) => verify(env, context, check));

export const cutResultsSteps = (env) => withCompletedCuts(env, exercise)
  .map((step) => ({ ...step, name: 'cut-results' }));

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'cut-results', order: -2,
  steps: cutResultsSteps,
  scope: [
    { glob: `${src}/marketing/{results*,release*,media-*,cut-*,render-cut,board,contract,enquiry,inbox-contract,inbox-panel}.{ts,tsx}`, why: 'cut evidence and signed release history' },
    { glob: `${src}/jobs/{buyer-history,buyer-observations,collection-gap,commission,deal-money,partner-terms,funnel-rates,monthly-plan,monthly-target,freshness}.ts`, why: 'buyer history, Cairo dates and receipt evidence' },
    { glob: `${src}/{scripts/exposure,fields/person-stages,fields/property-types,fields/type-facts,connections/page-answer}.ts`, why: 'buyer stages and Page replies' },
    { glob: `${src}/vivia/{answer,limited-replies,checklist,context,media,readiness,sayable}.ts`, why: 'source of a signed reply' },
    { glob: `${src}/posts/{mp4-probe,specs}.ts`, why: 'approved media' },
    { glob: `${src}/logic-functions/marketing-releases.logic-function.ts`, why: 'signed-in results route' },
    { glob: `${src}/front-components/{marketing*,app-route,serialized-value}.{ts,tsx}`, why: 'campaign controls' },
  ],
};
