import assert from 'node:assert/strict';

import { appUid } from '../../../alameen/dev/app-id.mjs';
import { OURS, TEST, untilServer, workspaceApi } from './api.mjs';
import { group as cutResults, withCompletedCuts } from './cut-results.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';

const routeName = '/marketing-campaigns';
const house = 'a1a00000-0000-4000-8000-000003000002';
const control = (page, name) => page.getByTestId('shoot-' + name);
const hook = 'بكام شقة وسط البلد؟';
const audience = 'مهتمين بشقق وسط البلد';
const reason = 'محادثات مؤهلة ومعاينات أكتر';
const next = 'نستنى تقرير المشاهدين المؤهلين';
const dismiss = 'لسه بنجمع أسئلة العملاء';
const ids = (values) => `{ id: { in: ${JSON.stringify(values)} } }`;

async function withGoal({ route, keyApp, metadata, gql }, run) {
  const read = () => route('/monthly-target', {}, 'owner');
  const before = await read();
  assert.equal(before.release.accepted, null);
  assert.equal(before.release.revision, '', 'Use a disposable workspace without a saved plan');
  assert.ok(!before.release.trashed && before.release.canAccept);
  const { findOneApplication } = await metadata(OURS,
    `{ findOneApplication(id:"${keyApp}") { applicationVariables { key value } } }`);
  const prior = findOneApplication.applicationVariables.find((item) => item.key === 'MONTHLY_TARGET').value ?? '';
  assert.ok(!prior.includes('*'), 'Cannot restore a masked target');
  const set = (value) => metadata(OURS,
    'mutation($v:String!, $a:UUID!) { updateOneApplicationVariable(key:"MONTHLY_TARGET", value:$v, applicationId:$a) }',
    { v: value, a: keyApp });
  const target = before.report.collected + 60_000;
  const planId = appUid('releasePlan.' + before.report.month);
  const draft = {
    pipeline: '0', other: '0', commission: '30000', close: '10', held: '30',
    qualified: '2', viewers: '500', yield: '3', capacity: '3', lag: '0',
  };
  let accepted;
  try {
    await set(String(target));
    const { report: { month, day, worksheet } } = await untilServer('monthly target', read, { report: { target } });
    assert.equal(worksheet.gap, 60_000);
    const acceptRelease = { month, day, mode: 'cash', target, gap: worksheet.gap, draft };
    accepted = acceptRelease;
    const result = await route('/monthly-target', { acceptRelease, revision: '' }, 'owner');
    assert.ok(result.saved);
    assert.deepEqual((await read()).release.accepted, acceptRelease);
    await run();
  } finally {
    await set(prior);
    if (accepted) {
      const { releasePlans } = await gql(`{ releasePlans(filter:${ids([planId])}) { edges { node { version } } } }`);
      if (releasePlans.edges.length) {
        const { version } = releasePlans.edges[0].node;
        assert.deepEqual(JSON.parse(version), accepted);
        await gql(`mutation { destroyReleasePlans(filter:{ id:{eq:"${planId}"} version:{eq:${JSON.stringify(version)}} }) { id } }`);
      }
    }
    await untilServer('restored monthly target and plan', read, {
      report: { target: before.report.target }, release: { revision: '', accepted: null },
    });
  }
}

async function observe({ route, campaignId }, cuts) {
  const request = async (body) => {
    const reply = await route('/marketing-releases', { campaignId, ...body }, 'owner');
    assert.ok(reply.ok, reply.reason);
    return reply.results;
  };
  let report = await request({ action: 'results' });
  for (const { receipt, views } of cuts) {
    report = await request({ action: 'metrics', version: receipt.version, revision: report.revision,
      metrics: { source: 'Page test ' + views, views } });
  }
  assert.equal(report.immature, false);
  assert.equal(report.unknown, 0);
  for (const { receipt, views, buyers, held } of cuts) {
    const cut = report.cuts.find((candidate) => candidate.cutId === receipt.cutId);
    assert.equal(cut.posts[0].observation.metrics.views, views);
    assert.equal(cut.paths.filter((path) => path.records.qualified.length).length, buyers.length);
    assert.equal(cut.paths.flatMap((path) => path.records.held).length, held.length);
  }
}

async function submit(page, name, action = name) {
  const button = control(page, name).and(page.locator(':enabled'));
  await button.focus();
  await button.and(page.locator(':focus')).waitFor();
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(routeName)
    && response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
  await page.keyboard.press('Enter');
  const response = await saved;
  const result = await response.json();
  console.log('    ', new Date().toISOString(), action, result.ok ? 'ok' : result.reason);
  return { result, request: response.request().postDataJSON() };
}

const open = async (page) => {
  await page.locator('a[href^="/page/"]').filter({ hasText: 'التسويق' }).first().click();
  const { result } = await submit(page, 'open', 'suggest');
  assert.ok(result.ok, result.reason);
  return result.board;
};

async function check(env, context, { cuts }) {
  const { owner, partner, campaignId, route, gql, shot } = context;
  const { graphql, removeEventsAbout } = workspaceApi(env);
  const listing = async () => (await gql(`{ listing(filter:{id:{eq:"${SAMPLE_LISTING}"}}) {
    status askingPrice { amountMicros currencyCode } } }`)).listing;
  const priceWrites = new Map();
  const update = async (data) => {
    const { updateListing } = await gql('mutation($id:UUID!, $data:ListingUpdateInput!) { updateListing(id:$id, data:$data) { id updatedAt } }',
      { id: SAMPLE_LISTING, data });
    if (data.askingPrice && Number(data.askingPrice.amountMicros) !== price) {
      price = Number(data.askingPrice.amountMicros);
      priceWrites.set(Date.parse(updateListing.updatedAt), price / 1e6);
    }
  };
  const effects = () => gql('{ tasks { totalCount } posts { totalCount } mediaSends { totalCount } }');
  const campaigns = async () => (await gql(`{ marketingCampaigns(filter:{listingId:{in:${JSON.stringify([SAMPLE_LISTING, house])}}}) {
    edges { node { id listingId stage } } } }`)).marketingCampaigns.edges.map((edge) => edge.node);
  const before = await listing();
  let price = Number(before.askingPrice.amountMicros);
  assert.equal(before.status, 'AVAILABLE');
  const originals = (await campaigns()).map((row) => row.id);
  const drafts = async () => (await campaigns()).filter((row) => !originals.includes(row.id));
  const decisions = async () => (await gql('{ shootDecisions { edges { node { id version } } } }'))
    .shootDecisions.edges.map(({ node }) => ({ id: node.id, choice: JSON.parse(node.version) }));
  assert.deepEqual(await decisions(), [], 'Use an isolated workspace with no prior shoot decisions');
  const { board } = await route(routeName, { action: 'list' }, 'owner');
  try {
    await observe(context, cuts);
    await withGoal(context, async () => {
      const baseline = await effects();
      const field = (name) => control(owner, name);
      for (const seat of ['agent', 'outsider']) {
        assert.equal((await route(routeName, { action: 'suggest' }, seat)).reason, 'forbidden');
      }
      const initial = await open(owner);
      const { required, heldRate, ...goal } = initial.goal;
      assert.deepEqual(goal, { gap: 60000, marketing: 60000, mode: 'cash', shoots: 3 });
      assert.equal(heldRate, 0.3);
      assert.deepEqual([required.deals, required.held, required.qualified, required.releases], [2, 20, 67, 7]);
      const [proposal] = initial.proposals;
      assert.equal(proposal.listingId, SAMPLE_LISTING);
      assert.equal(proposal.best.version, cuts[1].receipt.version);
      assert.equal(proposal.other.version, cuts[0].receipt.version);
      assert.deepEqual([proposal.best.qualified, proposal.best.held, proposal.best.closed], [19, 6, 1]);
      assert.deepEqual([proposal.other.qualified, proposal.other.held, proposal.other.closed], [8, 1, 0]);
      assert.equal(await field('listing').inputValue(), SAMPLE_LISTING);
      const evidence = field('evidence');
      await evidence.waitFor();
      assert.equal(await evidence.evaluate((node) => getComputedStyle(node).direction), 'rtl');
      const rendered = (await evidence.innerText()).replace(/[٬,]/g, '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632);
      console.log('     Downtown comparison', rendered);
      for (const count of [50000, 8000, 8, 19, 1, 6]) assert.match(rendered, new RegExp('\\b' + count + '\\b'));
      await shot(owner, 'next-shoot-evidence');
      const fill = async () => {
        await field('listing').selectOption(SAMPLE_LISTING);
        await field('hook').fill('تجربة');
        await field('hook').clear();
        assert.equal(await field('hook').inputValue(), '');
        await field('hook').fill(hook);
        await field('reason').fill(reason);
        await field('audience').fill(audience);
        await field('minimum').fill('550');
        assert.equal(await field('start').inputValue(), board.today);
        assert.ok((await field('end').inputValue()) > board.today);
      };
      const desktop = owner.viewportSize();
      const reopen = async () => {
        await owner.reload();
        assert.ok((await submit(owner, 'open', 'suggest')).result.ok);
      };
      for (const viewport of [desktop, { width: 390, height: 844 }]) {
        if (viewport !== desktop) {
          await owner.setViewportSize(viewport);
          await reopen();
        }
        for (const data of [{ askingPrice: { amountMicros: 1950000000000, currencyCode: 'EGP' } }, { status: 'WITHDRAWN' }]) {
          await fill();
          await update(data);
          assert.equal((await submit(owner, 'accept')).result.reason, 'conflict');
          const alert = field('error');
          await alert.waitFor();
          // Measure the first response before any focus, scroll or screenshot. Include clipping ancestors.
          const visible = await alert.evaluate((node) => new Promise((resolve) => {
            const observer = new IntersectionObserver(([entry]) => {
              observer.disconnect();
              const { top, bottom, width } = entry.boundingClientRect;
              resolve({ top, bottom, width, ratio: entry.intersectionRatio, text: node.innerText, role: node.getAttribute('role') });
            });
            observer.observe(node);
          }));
          console.log('     First keyboard rejection', viewport, visible);
          assert.equal(visible.role, 'alert');
          assert.match(visible.text, data.status ? /العرض مش متاح/ : /السعر اتغيّر/);
          assert.ok(visible.width > 0 && visible.bottom > visible.top && visible.ratio >= 0.99);
          assert.equal(await field('hook').inputValue(), hook);
          await shot(owner, 'next-shoot-' + (data.status ? 'withdrawn' : 'price') + '-' + viewport.width);
          assert.deepEqual(await drafts(), []);
          assert.deepEqual(await decisions(), []);
          await update(before);
          await reopen();
        }
      }
      await owner.setViewportSize(desktop);
      await reopen();
      await fill();
      const { result, request } = await submit(owner, 'accept');
      assert.ok(result.ok, result.reason);
      for (const seat of ['agent', 'outsider']) assert.equal((await route(routeName, request, seat)).reason, 'forbidden');
      const retry = await route(routeName, request, 'dad');
      assert.ok(retry.ok, retry.reason);
      assert.equal(retry.board.experiments[0].cardId, result.board.experiments[0].cardId);
      const saved = await drafts();
      assert.equal(saved.length, 1);
      const [draft] = saved;
      assert.equal(draft.stage, 'PLAN');
      assert.equal(draft.listingId, SAMPLE_LISTING);
      const accepted = await decisions();
      assert.equal(accepted.length, 1);
      const { choice } = accepted[0];
      assert.equal(choice.sourceId, campaignId);
      assert.equal(choice.cardId, draft.id);
      assert.equal(choice.reason, reason);
      assert.equal(choice.hook, hook);
      assert.equal(choice.method, 'recut');
      assert.equal(choice.test.minimum, 550);
      assert.equal(choice.test.audience, audience);
      assert.equal(choice.test.account, 'test-page-268');
      const hidden = await graphql(TEST, `{
        marketingCampaigns(filter:${ids([draft.id])}) { totalCount }
        shootDecisions(filter:${ids([choice.id])}) { totalCount }
      }`);
      assert.equal(hidden.marketingCampaigns.totalCount + hidden.shootDecisions.totalCount, 0);
      assert.equal((await open(partner)).experiments[0].cardId, draft.id);
      await partner.getByTestId('marketing-card-' + draft.id).waitFor();
      await shot(partner, 'next-shoot-draft');
      assert.ok((await submit(partner, 'replay')).result.ok);
      const verdict = control(partner, 'verdict');
      await verdict.filter({ hasText: 'غير حاسمة' }).waitFor();
      console.log('     Partner replay', await verdict.innerText());
      await control(partner, 'next').fill(next);
      assert.ok((await submit(partner, 'record')).result.ok);
      await partner.locator('span').filter({ hasText: next }).first().waitFor();
      await shot(partner, 'next-shoot-inconclusive');
      await owner.reload();
      assert.ok((await submit(owner, 'open', 'suggest')).result.ok);
      await owner.locator('span').filter({ hasText: next }).first().waitFor();
      const history = (await decisions())[0].choice.history;
      assert.equal(history.length, 1);
      assert.equal(history[0].next, next);
      assert.equal(history[0].outcome.verdict, 'inconclusive');
      await field('listing').selectOption(house);
      await field('reason').fill(dismiss);
      assert.ok((await submit(owner, 'dismiss')).result.ok);
      await owner.reload();
      await owner.getByTestId('marketing-card-' + draft.id).waitFor();
      assert.deepEqual((await drafts()).map((row) => row.id), [draft.id]);
      const rejected = (await decisions()).find((row) => row.choice.listingId === house);
      assert.equal(rejected.choice.action, 'dismiss');
      assert.equal(rejected.choice.reason, dismiss);
      assert.deepEqual(await effects(), baseline);
      console.log('     One draft across both accounts. No task, post or send. Agent, outsider and second workspace excluded.');
      await shot(owner, 'next-shoot-rejected');
    });
  } finally {
    await update(before);
    assert.deepEqual(await listing(), before);
    const owned = (await decisions()).filter(({ choice }) =>
      choice.sourceId === campaignId || (choice.listingId === house && choice.reason === dismiss));
    const cards = owned.map(({ choice }) => choice.cardId).filter(Boolean);
    const keys = owned.map((row) => row.id);
    if (cards.length) await gql(`mutation { deleteMarketingCampaigns(filter:${ids(cards)}) { id } }`);
    if (keys.length) await gql(`mutation { destroyShootDecisions(filter:${ids(keys)}) { id } }`);
    await removeEventsAbout([...cards, ...keys]);
    if (priceWrites.size) {
      const changes = async () => {
        const { opsEvents } = await gql(`{ opsEvents(filter:{ listingId:{eq:"${SAMPLE_LISTING}"} eventType:{eq:"crm.listing.price_changed"} }) {
          edges { node { id occurredAt payload } } } }`);
        return opsEvents.edges.map(({ node }) => node).filter((event) =>
          priceWrites.has(Date.parse(event.occurredAt)) && priceWrites.get(Date.parse(event.occurredAt)) === event.payload.to.amount);
      };
      const events = await untilServer('trial price changes', changes, (rows) => rows.length === priceWrites.size);
      await gql(`mutation { deleteOpsEvents(filter:${ids(events.map((event) => event.id))}) { id } }`);
      assert.deepEqual(await changes(), []);
    }
    assert.deepEqual(await drafts(), []);
    assert.deepEqual(await decisions(), []);
    console.log('     Restored sample, removed trial campaigns and release plan.');
  }
}

export const nextShootSteps = (env) => withCompletedCuts(env, (context, sample) => check(env, context, sample))
  .map((step) => ({ ...step, name: 'next-shoot' }));

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'next-shoot', order: -3, steps: nextShootSteps,
  scope: [
    ...cutResults.scope,
    { glob: `${src}/marketing/{shoot*,campaigns,inbox}.{ts,tsx}`, why: 'recommendations and campaign decisions' },
    { glob: `${src}/logic-functions/marketing-campaigns.logic-function.ts`, why: 'proposal and experiment route' },
    { glob: `${src}/{objects/marketing-campaign.object.ts,objects/shoot-decision.object.ts,page-layouts/shoot-decision-record-page.page-layout.ts}`, why: 'persistent experiment' },
    { glob: `${src}/{decisions/display,pulse/io,pulse/new-listings,vivia/update-guards,vivia/question-review,vivia/question-visibility}.ts`, why: 'signed marketing evidence' },
  ],
};
