import assert from 'node:assert/strict';

import { OURS, workspaceApi } from './api.mjs';

export const commissionSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, route, removeEventsAbout, untilSaved } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  let dealId;
  const payments = async () => {
    const { dealPayments } = await gql(`{ dealPayments(filter: { dealId: { eq: "${dealId}" } }) {
      edges { node { id purpose paidAt updatedAt receiptHistory amount { amountMicros } } }
    } }`);
    return dealPayments.edges.map(({ node }) => node);
  };
  const cleanup = async () => {
    if (!dealId) return;
    const ids = (await payments()).map(({ id }) => id);
    if (ids.length) await gql(`mutation { deleteDealPayments(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    assert.equal((await payments()).length, 0);
    await gql(`mutation { deleteDeal(id: "${dealId}") { id } }`);
    await removeEventsAbout([dealId, ...ids]);
    await untilSaved('deals', dealId, 'id', null);
    dealId = undefined;
  };
  const steps = [
    {
      name: 'commission-reconcile',
      async run({ page }) {
        const monthly = async () => (await route('/monthly-target')).report.collected;
        const before = await monthly();
        const name = `Commission probe ${Date.now()}`;
        const { createDeal } = await gql(`mutation { createDeal(data: { name: "${name}", stage: AGREED,
          buyerPercent: 1, sellerPercent: 1, soldPrice: { amountMicros: 3000000000000, currencyCode: "EGP" } }) { id } }`);
        dealId = createDeal.id;
        const control = (id) => page.getByTestId('commission-' + id);
        const click = (id) => control(id).click();
        const open = async () => {
          await control('card-' + dealId).press('Enter');
          await control('detail').waitFor();
        };
        const check = async (expected, collected, outstanding) => {
          for (const [key, value] of Object.entries({ expected, collected, outstanding })) {
            assert.equal((await control(key).innerText()).trim(), value.toLocaleString('en-US') + ' EGP', key);
          }
        };
        const save = async () => {
          await click('save');
          await control('status').getByText('Saved and recalculated').waitFor();
          await control('editor').waitFor({ state: 'hidden' });
        };
        const add = async (purpose, amount) => {
          await click('add');
          await control('purpose').selectOption(purpose);
          await control('amount').fill(String(amount));
          await save();
        };
        await page.goto(FRONT);
        await page.getByText('Money', { exact: true }).first().click();
        await page.waitForURL(/\/page\//);
        await open();
        await check(60000, 0, 60000);
        await add('BUYER_COMMISSION', 10000);
        await add('SELLER_COMMISSION', 30000);
        await check(60000, 40000, 20000);
        await add('DEPOSIT', 100000);
        await check(60000, 40000, 20000);
        await page.reload();
        await control('column-partial').getByText(name).waitFor();
        await open();
        await check(60000, 40000, 20000);
        await shot(page, 'commission-partial');
        assert.equal(await monthly(), before + 40000);
        const original = await payments();
        assert.equal(original.length, 3);
        const buyer = original.find((p) => p.purpose === 'BUYER_COMMISSION');
        const denied = await route('/commission', { action: 'reverse', dealId, id: crypto.randomUUID(),
          paymentId: buyer.id, updatedAt: buyer.updatedAt, amount: 0 }, 'agent');
        assert.equal(denied.error, 'forbidden');
        assert.equal(denied.deals, null);
        await click('edit-buyer');
        await control('percent').fill('2');
        await save();
        await check(90000, 40000, 50000);
        await click('edit-buyer');
        await control('agreed').fill('25000');
        await save();
        await check(55000, 40000, 15000);
        await click('correct-' + buyer.id);
        await control('amount').fill('8000');
        await save();
        await check(55000, 38000, 17000);
        const receipt = async () => (await payments()).find((p) => p.id === buyer.id);
        const [correction] = JSON.parse((await receipt()).receiptHistory);
        const replay = await route('/commission', { action: 'correct', id: correction.id, dealId,
          paymentId: buyer.id, updatedAt: buyer.updatedAt, amount: 8000 });
        assert.equal(replay.error, undefined);
        assert.deepEqual(JSON.parse((await receipt()).receiptHistory), [correction]);
        assert.equal(await monthly(), before + 38000);
        await page.getByTestId('monthly-target-refresh').click();
        await page.getByTestId('monthly-target-headline').getByText((before + 38000).toLocaleString('en-US') + ' EGP').waitFor();
        await click('reverse-' + buyer.id);
        await save();
        await page.reload();
        await open();
        await check(55000, 30000, 25000);
        assert.equal(await monthly(), before + 30000);
        const reversed = await receipt();
        assert.equal(reversed.paidAt, buyer.paidAt);
        assert.equal(reversed.purpose, buyer.purpose);
        assert.equal((await payments()).length, 3);
        assert.deepEqual(JSON.parse(reversed.receiptHistory).map(({ before, after }) => [before, after]), [[10000, 8000], [8000, 0]]);
        await untilSaved('deals', dealId, 'buyerCollected { amountMicros } sellerCollected { amountMicros } commissionUncollected { amountMicros }',
          { buyerCollected: { amountMicros: 0 }, sellerCollected: { amountMicros: 30000000000 }, commissionUncollected: { amountMicros: 25000000000 } });
        await shot(page, 'commission-reversed');
        await click('deal');
        await page.waitForURL((url) => url.pathname.includes(dealId));
        await page.reload();
        await page.getByText(name, { exact: true }).first().waitFor();
      },
    },
    { name: 'cleanup-commission', run: cleanup },
  ];
  steps.cleanup = cleanup;
  return steps;
};

export const group = {
  name: 'commission', order: 141, steps: commissionSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/{front-components/referral-rewards.tsx,jobs/referral.ts}', why: 'The referral section renders alongside commissions' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/phone.ts', why: 'Arabic digits in money inputs' },
    { glob: 'packages/twenty-apps/alameen/src/{jobs/monthly-target.ts,jobs/funnel-rates.ts,objects/deal-payment.object.ts,page-layouts/money.page-layout.ts,front-components/monthly-target.front-component.tsx,logic-functions/monthly-target.logic-function.ts}', why: 'The board shares the Money page and reconciles with monthly receipts' },
    { glob: 'packages/twenty-apps/alameen/src/{jobs/commission.ts,logic-functions/commission.logic-function.ts,front-components/commission*.tsx,front-components/partner-board.tsx,jobs/partner-balance.ts}', why: 'Receipt board and its calculations' },
  ],
};
