import assert from 'node:assert/strict';

import { OURS, workspaceApi } from './api.mjs';

const SAMPLE_FLAT = 'a1a00000-0000-4000-8000-000002000001';
const REPLY = 'EGP 10000 2026-01-15';
const control = (page, key) => page.getByTestId('partner-' + key);

export const partnerBalanceSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, runJob, route, removeEventsAbout, untilSaved } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const run = Date.now();
  const name = `Downtown partner sale ${run}`;
  const ids = {};
  const create = async (kind, data) => (await gql(`mutation { create${kind}(data: { ${data} }) { id } }`))['create' + kind].id;
  const share = (percent, day) => create('ListingShare', `listingId: "${ids.listing}", officeId: "${ids.office}",
    sharePercent: ${percent}, sharedAt: "2026-01-${day}T12:00:00Z"`);
  const sale = (label) => create('Deal', `name: "${label}", stage: CONTRACT_SIGNED, dealType: SALE,
    listingId: "${ids.listing}", partnerOfficeId: "${ids.office}", agreedAt: "2026-01-10T12:00:00Z",
    soldPrice: { amountMicros: 1750000000000, currencyCode: "EGP" }, buyerPercent: 0, sellerPercent: 2, realtorSharePercent: 20`);
  const balance = async (dealId) => (await route('/partner-balance', { action: 'read' })).rows.find((r) => r.dealId === dealId);
  const payments = async (dealId) => {
    const { dealPayments } = await gql(`{ dealPayments(filter: { dealId: { eq: "${dealId}" } }) {
      edges { node { id purpose paidAt amount { amountMicros currencyCode } } }
    } }`);
    return dealPayments.edges.map(({ node }) => node);
  };
  const cleanup = async () => {
    if (!ids.office) return;
    const touched = [];
    const remove = async (plural, rows) => {
      const live = rows.filter(Boolean);
      if (!live.length) return;
      const filter = `{ id: { in: ${JSON.stringify(live)} } }`;
      await gql(`mutation { delete${plural}(filter: ${filter}) { id } }`);
      const key = plural[0].toLowerCase() + plural.slice(1);
      await untilSaved(key, filter, 'id', null);
      touched.push(...live);
    };
    for (const id of [ids.deal, ids.other].filter(Boolean)) {
      await remove('DealPayments', (await payments(id)).map((row) => row.id));
    }
    await remove('Deals', [ids.deal, ids.other]);
    await remove('ListingShares', [ids.original, ids.later, ids.newest]);
    await remove('Listings', [ids.listing]);
    await remove('Companies', [ids.office]);
    await removeEventsAbout(touched);
    await untilSaved('opsEvents', `{ subjectId: { in: ${JSON.stringify(touched)} } }`, 'id', null);
    ids.office = undefined;
  };
  const inspectLink = async (page, controlId, recordId, field, value) => {
    const board = page.url();
    await control(page, controlId).click();
    await page.waitForURL((url) => url.pathname.includes(recordId));
    await page.reload();
    await page.locator(`[id^="fields-"][id$="-${field}"]`).first().getByText(value, { exact: true }).first().waitFor();
    await page.goto(board);
  };
  const open = async (page, dealId) => {
    await control(page, 'card-' + dealId).press('Enter');
    await control(page, 'detail').waitFor();
  };
  const check = async (page, share, paid, owed, internal) => {
    for (const [key, amount] of Object.entries({ expected: 35000, received: 0, share, paid, owed, internal })) {
      const text = amount.toLocaleString('en-US') + ' EGP';
      await control(page, key).filter({ hasText: text }).waitFor();
      assert.equal((await control(page, key).innerText()).trim(), text, key);
    }
  };
  const reply = async (page, text) => {
    await control(page, 'reply').fill(text);
    await control(page, 'add-reply').click();
    await control(page, 'replies').filter({ hasText: text }).waitFor();
  };
  const steps = [
    {
      name: 'partner-agreement',
      async run({ page }) {
        ids.office = await create('Company', `name: "Partner office ${run}", relationship: PARTNER`);
        ids.listing = await create('Listing', `name: "Downtown ${run}", propertyId: "${SAMPLE_FLAT}", dealType: SALE,
          status: AVAILABLE, askingPrice: { amountMicros: 1750000000000, currencyCode: "EGP" }`);
        ids.original = await share(50, '05');
        ids.later = await share(60, '20');
        ids.deal = await sale(name);
        ids.other = await sale(`Disputed sale ${run}`);
        await runJob('deal-money');
        const first = await balance(ids.deal);
        assert.equal(first.copied.id, ids.original);
        assert.equal(first.copied.sharedAt.slice(0, 10), '2026-01-05');
        assert.equal(first.prospective.id, ids.later);
        const denied = await route('/partner-balance', { action: 'read' }, 'agent');
        assert.equal(denied.error, 'forbidden');
        assert.equal(denied.rows, null);
        await page.goto(FRONT);
        await page.getByText('Money', { exact: true }).first().click();
        await page.waitForURL(/\/page\//);
        const money = (key) => page.getByTestId('commission-' + key);
        await money('filter-query').fill(name);
        const checkView = async (view) => {
          await money(view).getByTestId('commission-card-' + ids.deal).waitFor();
          await control(page, view).getByTestId('partner-card-' + ids.deal).waitFor();
          await money('subtotal').filter({ hasText: /^35,000 EGP$/ }).waitFor();
          await control(page, 'subtotal').filter({ hasText: /^17,500 EGP$/ }).waitFor();
          assert.equal(await control(page, 'card-' + ids.other).count(), 0);
        };
        await checkView('board');
        await money('view-list').press('Enter');
        await checkView('list');
        await open(page, ids.deal);
        await money('card-' + ids.deal).waitFor({ state: 'hidden' });
        await money('view-board').press('Space');
        await check(page, 17500, 0, 17500, 3500);
        await control(page, 'back').press('Enter');
        await checkView('board');
        await money('view-list').press('Enter');
        await money('filter-kind').selectOption('partner');
        await money('filter-status').selectOption('owed');
        await money('card-' + ids.deal).waitFor({ state: 'hidden' });
        await open(page, ids.deal);
        await control(page, 'back').press('Space');
        await control(page, 'list').getByTestId('partner-card-' + ids.deal).waitFor();
        assert.equal(await money('filter-query').inputValue(), name);
        assert.equal(await money('filter-status').inputValue(), 'owed');
        assert.equal(await money('filter-kind').inputValue(), 'partner');
        await open(page, ids.deal);
        await control(page, 'copied').filter({ hasText: '50%' }).waitFor();
        await control(page, 'prospective').filter({ hasText: '60%' }).waitFor();
        await check(page, 17500, 0, 17500, 3500);
        await shot(page, 'partner-agreement');
        await inspectLink(page, 'copied', ids.original, 'sharePercent', '50');
        await open(page, ids.deal);
      },
    },
    {
      name: 'partner-settlement',
      async run({ page }) {
        await control(page, 'draft').press('Space');
        await control(page, 'question').filter({ hasText: ids.deal }).waitFor();
        const question = await control(page, 'question').innerText();
        assert.ok(question.includes(name) && question.includes('1/10/2026') && question.includes('Dad'));
        await reply(page, 'Maybe');
        assert.equal(await control(page, 'confirm').count(), 0);
        await reply(page, REPLY);
        await control(page, 'confirm').waitFor();
        const { updatedAt, candidate } = await balance(ids.deal);
        const retry = await route('/partner-balance', { action: 'reply', dealId: ids.deal, updatedAt, text: REPLY });
        assert.equal(retry.rows.find((row) => row.dealId === ids.deal).replies.length, 2);
        const confirm = { action: 'confirm', dealId: ids.deal, updatedAt, replyId: candidate.replyId };
        assert.equal((await route('/partner-balance', confirm, 'agent')).error, 'forbidden');
        assert.deepEqual(await payments(ids.deal), []);
        await control(page, 'confirm').click();
        await check(page, 17500, 10000, 7500, 3500);
        const replay = await route('/partner-balance', confirm);
        assert.ok(!replay.error || replay.error === 'conflict');
        const rows = await payments(ids.deal);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].purpose, 'PARTNER_PAYOUT');
        assert.equal(rows[0].paidAt.slice(0, 10), '2026-01-15');
        assert.equal(rows[0].amount.currencyCode, 'EGP');
        assert.equal(Number(rows[0].amount.amountMicros), 10000000000);
        await page.reload();
        await open(page, ids.deal);
        await check(page, 17500, 10000, 7500, 3500);
        await control(page, 'payout-' + rows[0].id).waitFor();
        await shot(page, 'partner-settlement');
        await inspectLink(page, 'payout-' + rows[0].id, rows[0].id, 'amount', '10k');
        await open(page, ids.other);
        await control(page, 'draft').click();
        await reply(page, REPLY);
        const other = await balance(ids.other);
        await reply(page, 'EGP 9000 2026-01-15');
        await control(page, 'conflict').waitFor();
        assert.equal(await control(page, 'confirm').count(), 0);
        const stale = await route('/partner-balance', { action: 'confirm', dealId: ids.other,
          updatedAt: other.updatedAt, replyId: other.candidate.replyId });
        assert.equal(stale.error, 'conflict');
        assert.deepEqual(await payments(ids.other), []);
      },
    },
    {
      name: 'partner-override',
      async run({ page }) {
        await page.reload();
        await open(page, ids.deal);
        await control(page, 'edit').click();
        await control(page, 'override-percent').fill('30');
        await control(page, 'override-percent').press('Escape');
        await control(page, 'override-percent').waitFor({ state: 'hidden' });
        await control(page, 'edit').click();
        assert.equal(await control(page, 'override-percent').inputValue(), '50');
        await control(page, 'override-percent').fill('40');
        await control(page, 'reason').fill('Signed amendment');
        await control(page, 'save').click();
        await control(page, 'overrides').filter({ hasText: 'Signed amendment' }).waitFor();
        await check(page, 14000, 10000, 4000, 4200);
        ids.newest = await share(70, '25');
        await runJob('deal-money');
        await page.reload();
        await open(page, ids.deal);
        await control(page, 'copied').filter({ hasText: '50%' }).waitFor();
        await control(page, 'prospective').filter({ hasText: '70%' }).waitFor();
        await control(page, 'overrides').filter({ hasText: 'Signed amendment' }).waitFor();
        await check(page, 14000, 10000, 4000, 4200);
        await untilSaved('deals', ids.deal, 'partnerSharePercent partnerPaidAmount { amountMicros } partnerOwedAmount { amountMicros } realtorShareAmount { amountMicros } sellerCollected { amountMicros } buyerCollected { amountMicros }',
          { partnerSharePercent: 40, partnerPaidAmount: { amountMicros: 10000000000 }, partnerOwedAmount: { amountMicros: 4000000000 },
            realtorShareAmount: { amountMicros: 4200000000 }, sellerCollected: { amountMicros: 0 }, buyerCollected: { amountMicros: 0 } });
        await shot(page, 'partner-override');
        await control(page, 'deal').click();
        await page.waitForURL((url) => url.pathname.includes(ids.deal));
        await page.reload();
        await page.getByText(name, { exact: true }).first().waitFor();
      },
    },
    { name: 'cleanup-partner-balance', run: cleanup },
  ];
  steps.cleanup = cleanup;
  return steps;
};

const SRC = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'partner-balance', order: 142, steps: partnerBalanceSteps,
  scope: [
    { glob: `${SRC}/{jobs/partner-*.ts,logic-functions/partner-balance.logic-function.ts,front-components/partner-board.tsx,fields/partner-terms*.field.ts}`, why: 'Partner terms and settlement evidence' },
    { glob: `${SRC}/{jobs/deal-money.ts,jobs/commission.ts,logic-functions/deal-money.logic-function.ts,objects/deal.object.ts,objects/deal-payment.object.ts,objects/listing-share.object.ts,views/deal-fields.view.ts,command-center/modules/deals.module.ts}`, why: 'The agreement, payout and internal share use the deal ledger' },
    { glob: `${SRC}/{jobs/phone.ts,front-components/commission*.tsx,front-components/app-route.ts,front-components/serialized-value.ts,page-layouts/money.page-layout.ts}`, why: 'The partner section shares the commission board and input controls' },
  ],
};
