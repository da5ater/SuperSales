import assert from 'node:assert/strict';

import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const OWED_VIEW = 'مكافآت ترشيح لسه ما اتدفعتش';

export const referralsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    referrer: `مرشح${run}`,
    recipient: `مستفيد${run}`,
    land: `بيع أرض تجربة ${run}`,
    lead: `مترشح${run}`,
    deal: `صفقة ترشيح تجربة ${run}`,
    stillOwed: `صفقة ترشيح لسه تجربة ${run}`,
  };
  const fullName = (first) => `${first} تجربة`;
  const ids = { referrer: null, lead: null, deal: null };
  const { graphql, metadata, route, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  // A record tab by its link (the URL hash picks the tab); the sidebar has an item of the same name.
  const openPerson = async (page, id, name) => {
    await page.goto(`${FRONT}/object/person/${id}`);
    await page.reload(); // every value is read back from the server
    await expectText(page, fullName(name), 'the person page after a reload');
    await page.locator('a[data-testid^="tab-"]', { hasText: 'Client' }).first().click();
    await expectText(page, 'Client details', 'the Client tab');
  };
  const openDeal = async (page, id) => {
    await page.goto(`${FRONT}/object/deal/${id}`);
    await page.reload();
    await expectText(page, 'Proposal', 'the deal page with its Proposal section after a reload');
  };
  const field = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).first();
  const expectField = async (page, name, value) => {
    try { await field(page, name).getByText(value, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`the ${name} field shows "${(await field(page, name).count()) ? await field(page, name).innerText() : '(no such field)'}", expected ${value}`); }
  };
  const openOwedView = async (page) => {
    // By its id: view names are not unique across objects, and the picker text is ambiguous.
    const view = (await metadata(OURS, '{ getViews { id name } }')).getViews.find((v) => v.name === OWED_VIEW);
    if (!view) throw new Error(`no view ${OWED_VIEW}: is the app installed?`);
    await page.goto(`${FRONT}/objects/deals?viewId=${view.id}`);
    await page.reload();
  };

  // Soft-deletes the probes and their events through the API; safe to run twice or with nothing created.
  const removeProbes = async () => {
    const remove = async (plural, Plural, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { ${filter}, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const touched = [
      ...(await remove('deals', 'Deals', `name: { in: ${JSON.stringify([probe.deal, probe.stillOwed, probe.land])} }`)),
      ...(await remove('people', 'People', `name: { firstName: { in: ${JSON.stringify([probe.referrer, probe.lead, probe.recipient])} } }`)),
    ];
    await removeEventsAbout(touched);
  };

  const steps = [
    {
      // The lead's جه عن طريق card on its العميل tab: the referrer picked there is saved on the lead, and the
      // referrer's own رشّح لنا card lists the lead after a reload.
      name: 'referrals-link',
      async run({ page }) {
        const person = (first) => `{ name: { firstName: ${JSON.stringify(first)}, lastName: "تجربة" }, phones: { primaryPhoneNumber: "" } }`;
        ({ createPerson: { id: ids.referrer } } = await gql(`mutation { createPerson(data: ${person(probe.referrer)}) { id } }`));
        ({ createPerson: { id: ids.lead } } = await gql(`mutation { createPerson(data: ${person(probe.lead)}) { id } }`));

        await openPerson(page, ids.lead, probe.lead);
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-referredBy:"]').first().click();
        await page.keyboard.type(probe.referrer);
        await page.getByRole('listbox').getByText(fullName(probe.referrer), { exact: true }).click();
        await untilSaved('people', ids.lead, 'referredById', { referredById: ids.referrer });

        await openPerson(page, ids.lead, probe.lead);
        await expectText(page, fullName(probe.referrer), 'the lead\'s جه عن طريق card names the referrer after a reload');
        await openPerson(page, ids.referrer, probe.referrer);
        await expectText(page, fullName(probe.lead), 'the referrer\'s رشّح لنا card lists the lead after a reload');
        await shot(page, 'referrals-link');
      },
    },
    {
      // Two deals the referrer brought, their rewards owed: one shows on the deal page and both in the owed view,
      // whose footer sums them. Settled on Money, that one leaves the view and the other stays.
      name: 'referrals-reward',
      async run({ page }) {
        const owedDeal = async (name) => {
          const { createDeal: { id } } = await gql(`mutation { createDeal(data: { name: "${name}",
            buyerId: "${ids.lead}", stage: CLOSED, dealType: SALE }) { id } }`);
          const { version } = (await route('/referral')).deals.find((deal) => deal.id === id);
          const approved = await route('/referral', { action: 'approve', dealId: id, version,
            recipientId: ids.referrer, amount: 7000, terms: 'On closing' });
          assert.equal(approved.error, undefined);
          return id;
        };
        ids.deal = await owedDeal(probe.deal);
        await owedDeal(probe.stillOwed);

        await openDeal(page, ids.deal);
        await expectText(page, fullName(probe.referrer), 'the deal\'s جت عن طريق card names the referrer');
        await expectField(page, 'referralReward', '7k');
        await expectField(page, 'referralRewardStatus', 'Not yet paid');

        await openOwedView(page);
        await expectText(page, probe.deal, 'the owed view lists the probe deal after a reload');
        const footer = page.getByText(/^Sum of Referral reward/).filter({ visible: true }).first();
        try { await footer.waitFor({ timeout: 15000 }); }
        catch { throw new Error('the owed view has no Sum footer under مكافأة الترشيح'); }
        await shot(page, 'referrals-owed');

        await openDeal(page, ids.deal);
        await field(page, 'referralRewardStatus').click();
        assert.equal(await page.getByRole('listbox').count(), 0);
        await page.goto(FRONT);
        await page.getByText('Money', { exact: true }).first().click();
        await page.getByTestId('referral-settle-' + ids.deal).click();
        await page.getByTestId('referral-confirm-settlement').click();
        await page.getByTestId('referral-paid-date-' + ids.deal).waitFor();
        await untilSaved('deals', ids.deal, 'referralRewardStatus referralRewardPaidAt',
          (deal) => deal?.referralRewardStatus === 'PAID' && Number.isFinite(Date.parse(deal.referralRewardPaidAt)));

        await openDeal(page, ids.deal);
        await expectField(page, 'referralRewardStatus', 'Paid');
        await openOwedView(page);
        await expectText(page, probe.stillOwed, 'the owed view still lists the deal not paid yet');
        if (await page.getByText(probe.deal, { exact: true }).count()) throw new Error('the owed view still lists the deal after its reward was paid');
        await shot(page, 'referrals-paid');
      },
    },
    {
      name: 'referrals-settlement',
      async run({ page }) {
        const { createPerson: recipient } = await gql(`mutation { createPerson(data: {
          name: { firstName: "${probe.recipient}", lastName: "تجربة" }, phones: { primaryPhoneNumber: "" } }) { id } }`);
        const { createDeal: { id } } = await gql(`mutation { createDeal(data: { name: "${probe.land}",
          stage: CLOSED, dealType: SALE, buyerId: "${ids.lead}" }) { id } }`);
        await openPerson(page, ids.lead, probe.lead);
        const sale = page.getByTestId('row-id-' + id);
        await sale.getByText(probe.land, { exact: true }).waitFor();
        const board = () => route('/referral');
        const before = await board();
        assert.ok(!before.obligations.some((row) => row.dealId === id));
        const control = (name) => page.getByTestId('referral-' + name);
        const row = (queue) => control(queue).getByTestId('referral-deal-' + id);
        await page.goto(FRONT);
        await page.getByText('Money', { exact: true }).first().click();
        await row('unapproved').getByText(probe.land, { exact: true }).waitFor();
        const money = (key) => page.getByTestId('commission-' + key);
        const releaseRefresh = Promise.withResolvers();
        await page.route('**/s/referral', async (request) => {
          await releaseRefresh.promise;
          await request.continue();
        }, { times: 1 });
        try {
          const [refresh] = await Promise.all([
            page.waitForRequest('**/s/referral'),
            control('refresh').click(),
          ]);
          await page.locator('[data-testid^="commission-card-"]').first().click();
          await money('back').click();
          const review = control('approve-' + id);
          await review.click();
          const editor = row('unapproved').getByTestId('referral-editor');
          await editor.waitFor();
          await money('subtotal').waitFor({ state: 'hidden' });
          assert.ok(await money('filter-query').isDisabled());
          const reply = page.waitForResponse((response) => response.request() === refresh);
          releaseRefresh.resolve();
          const response = await reply;
          assert.ok(response.ok());
          await response.finished();
          await control('amount').fill('0');
          await editor.getByText('Enter a positive amount in whole EGP.').waitFor();
          for (const key of ['filter-query', 'filter-kind', 'filter-status']) {
            assert.ok(await money(key).isDisabled(), `delayed refresh must keep ${key} locked`);
          }
          assert.ok(await money('subtotal').isHidden());
          await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
          await money('subtotal').waitFor();
          assert.ok(await money('filter-query').isEnabled());
          assert.ok(await review.evaluate((node) => node === document.activeElement));
        } finally {
          releaseRefresh.resolve();
        }
        const checkDismissal = async (view, action, inside) => {
          const button = control(action + '-' + id);
          const opener = await button.elementHandle();
          const field = control(inside);
          const cancel = control('deal-' + id).getByRole('button', { name: 'Cancel', exact: true });
          const expectReturn = async (dismissal) => {
            await field.waitFor({ state: 'hidden' });
            if (action === 'approve') await money('subtotal').waitFor();
            const returned = await opener.evaluate(async (node) => {
              await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const { top, bottom, left, right } = node.getBoundingClientRect();
              const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
              return node === document.activeElement && node.contains(hit)
                && top >= 0 && bottom <= innerHeight && left >= 0 && right <= innerWidth;
            });
            assert.ok(returned, `${view} ${action} should focus its visible opener after ${dismissal}`);
            assert.equal(await button.getAttribute('aria-expanded'), 'false');
          };
          await button.press('Enter');
          await field.waitFor();
          await page.keyboard.press('Tab');
          assert.ok(await field.evaluate((node) => node === document.activeElement));
          if (action !== 'settle') {
            await control('amount').fill('0');
            await control('editor').getByText('Enter a positive amount in whole EGP.').waitFor();
            assert.ok(await control('save').isDisabled());
          }
          await page.keyboard.press('Escape');
          await expectReturn('Escape');
          await page.keyboard.press('Enter');
          await cancel.click();
          await expectReturn('Cancel');
          await opener.dispose();
        };
        for (const view of ['list', 'board']) {
          await money('view-' + view).press('Enter');
          await control(view).getByTestId('referral-deal-' + id).waitFor();
          await checkDismissal(view, 'approve', 'person-search');
        }
        assert.equal((await board()).subtotal, before.subtotal);
        await control('approve-' + id).press('Enter');
        await control('person-search').fill(probe.recipient);
        await control('search').click();
        await control('person-' + recipient.id).click();
        await control('terms').fill('On closing');
        await control('amount').fill('4500');
        await control('save').click();
        await row('unpaid').waitFor();
        assert.equal((await board()).subtotal, before.subtotal + 4500);
        await control('correct-' + id).click();
        await control('amount').fill('6000');
        await control('amount').press('Escape');
        await control('editor').waitFor({ state: 'hidden' });
        assert.equal((await board()).subtotal, before.subtotal + 4500);
        await control('correct-' + id).click();
        await control('amount').fill('5000');
        await control('save').click();
        await row('unpaid').getByText(/5,000/).first().waitFor();
        await page.reload();
        await row('unpaid').waitFor();
        const agreed = await board();
        const deal = agreed.deals.find((item) => item.id === id);
        assert.equal(deal.introducer.id, ids.referrer);
        assert.equal(deal.recipient.id, recipient.id);
        assert.equal(deal.terms, 'On closing');
        assert.equal(agreed.subtotal, before.subtotal + 5000);
        assert.ok((await control('subtotal').innerText()).includes(agreed.subtotal.toLocaleString('en-US')));
        assert.deepEqual(agreed.obligations.filter((item) => item.dealId === id).map((item) => item.id), ['referral:' + id]);
        const request = { action: 'settle', dealId: id, version: deal.version };
        assert.equal((await route('/referral', request, 'agent')).error, 'forbidden');
        await shot(page, 'referrals-agreed');
        await money('filter-query').fill(probe.land);
        await money('filter-kind').selectOption('referral');
        await money('filter-status').selectOption('owed');
        for (const view of ['list', 'board']) {
          await money('view-' + view).press('Enter');
          await control(view).getByTestId('referral-deal-' + id).waitFor();
          await checkDismissal(view, 'correct', 'person-search');
          await checkDismissal(view, 'settle', 'confirm-settlement');
          assert.equal((await board()).subtotal, agreed.subtotal);
          await control('subtotal').filter({ hasText: /^5,000 EGP$/ }).waitFor();
          assert.equal(await money('filter-query').inputValue(), probe.land);
          assert.equal(await money('filter-kind').inputValue(), 'referral');
          assert.equal(await money('filter-status').inputValue(), 'owed');
        }
        await money('filter-status').selectOption('all');
        await control('settle-' + id).press('Enter');
        await control('confirm-settlement').click();
        await row('paid').waitFor();
        const paidAt = (await board()).deals.find((item) => item.id === id).paidAt;
        assert.ok(Number.isFinite(Date.parse(paidAt)));
        for (let retry = 0; retry < 2; retry++) {
          const result = await route('/referral', request);
          assert.equal(result.error, undefined);
          assert.equal(result.deals.find((item) => item.id === id).paidAt, paidAt);
          assert.equal(result.subtotal, before.subtotal);
          assert.ok(!result.obligations.some((item) => item.dealId === id));
        }
        await page.reload();
        await row('paid').waitFor();
        assert.equal(await row('unpaid').count(), 0);
        assert.equal(await control('paid-date-' + id).getAttribute('datetime'), paidAt);
        await untilSaved('deals', id, 'referralRewardStatus referralRewardPaidAt referrerId',
          { referralRewardStatus: 'PAID', referralRewardPaidAt: paidAt, referrerId: recipient.id });
        await shot(page, 'referrals-settled');
        await openOwedView(page);
        await expectText(page, probe.stillOwed, 'unrelated reward remains unpaid');
        assert.equal(await page.getByText(probe.land, { exact: true }).count(), 0);
      },
    },
    {
      name: 'cleanup-referrals',
      async run() {
        await removeProbes();
        const { deals } = await gql(`{ deals(filter: { name: { in: ${JSON.stringify([probe.deal, probe.stillOwed, probe.land])} } }) { totalCount } }`);
        if (deals.totalCount) throw new Error(`${deals.totalCount} probe deal(s) still live after cleanup`);
        const { people } = await gql(`{ people(filter: { name: { firstName: { in: ${JSON.stringify([probe.referrer, probe.lead, probe.recipient])} } } }) { totalCount } }`);
        if (people.totalCount) throw new Error(`${people.totalCount} probe person(s) still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'referrals', order: 200, steps: referralsSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/{front-components/app-route.ts,front-components/serialized-value.ts,jobs/phone.ts}', why: 'Referral requests, form events and Arabic digits' },
    { glob: 'packages/twenty-apps/alameen/src/{page-layouts/person-wishes-tab.page-layout-tab.ts,views/deals-of-buyer.view.ts}', why: 'Follow the buyer to the sale' },
    { glob: 'packages/twenty-apps/alameen/src/{jobs/referral.ts,logic-functions/referral.logic-function.ts,front-components/referral*.tsx,front-components/commission*.tsx,fields/referral*.field.ts}', why: 'Referral agreements and simulated settlements on Money' },
  ],
};
