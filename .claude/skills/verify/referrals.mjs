// Steps for referral tracking (features/referrals.md): a lead's جه عن طريق picked on its العميل tab and shown
// back on the referrer's رشّح لنا card, and a deal's referral reward going from owed to paid on the deal page,
// listed in مكافآت ترشيح لسه ما اتدفعتش until it is paid. Every probe name is unique per run and the last step
// soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const OWED_VIEW = 'مكافآت ترشيح لسه ما اتدفعتش';

export const referralsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    referrer: `مرشح${run}`,
    lead: `مترشح${run}`,
    deal: `صفقة ترشيح تجربة ${run}`,
    stillOwed: `صفقة ترشيح لسه تجربة ${run}`,
  };
  const fullName = (first) => `${first} تجربة`;
  const ids = { referrer: null, lead: null, deal: null };
  const { graphql, metadata, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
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
    await page.locator('a[data-testid^="tab-"]', { hasText: 'العميل' }).first().click();
    await expectText(page, 'بيانات العميل', 'the العميل tab');
  };
  const openDeal = async (page, id) => {
    await page.goto(`${FRONT}/object/deal/${id}`);
    await page.reload();
    await expectText(page, 'الترشيح', 'the deal page with its الترشيح section after a reload');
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
      ...(await remove('deals', 'Deals', `name: { in: ${JSON.stringify([probe.deal, probe.stillOwed])} }`)),
      ...(await remove('people', 'People', `name: { firstName: { in: ${JSON.stringify([probe.referrer, probe.lead])} } }`)),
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
      // whose footer sums them. Marked paid on the deal page, that one leaves the view and the other stays.
      name: 'referrals-reward',
      async run({ page }) {
        const owedDeal = async (name) => (await gql(`mutation { createDeal(data: { name: ${JSON.stringify(name)}, referrerId: "${ids.referrer}",
          referralReward: { amountMicros: 7000000000, currencyCode: "EGP" }, referralRewardStatus: OWED }) { id } }`)).createDeal.id;
        ids.deal = await owedDeal(probe.deal);
        await owedDeal(probe.stillOwed);

        await openDeal(page, ids.deal);
        await expectText(page, fullName(probe.referrer), 'the deal\'s جت عن طريق card names the referrer');
        await expectField(page, 'referralReward', '7k');
        await expectField(page, 'referralRewardStatus', 'لسه ما اتدفعتش');

        await openOwedView(page);
        await expectText(page, probe.deal, 'the owed view lists the probe deal after a reload');
        const footer = page.getByText(/^Sum of مكافأة الترشيح/).filter({ visible: true }).first();
        try { await footer.waitFor({ timeout: 15000 }); }
        catch { throw new Error('the owed view has no Sum footer under مكافأة الترشيح'); }
        await shot(page, 'referrals-owed');

        // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
        await openDeal(page, ids.deal);
        const status = field(page, 'referralRewardStatus');
        await status.scrollIntoViewIfNeeded();
        const box = await status.boundingBox();
        await page.mouse.move(box.x + 40, box.y + box.height / 2);
        await page.waitForTimeout(300);
        await page.mouse.click(box.x + 40, box.y + box.height / 2);
        await page.getByRole('listbox').getByText('اتدفعت', { exact: true }).click();
        await page.getByRole('listbox').waitFor({ state: 'hidden' });
        await untilSaved('deals', ids.deal, 'referralRewardStatus', { referralRewardStatus: 'PAID' });

        await openDeal(page, ids.deal);
        await expectField(page, 'referralRewardStatus', 'اتدفعت');
        await openOwedView(page);
        await expectText(page, probe.stillOwed, 'the owed view still lists the deal not paid yet');
        if (await page.getByText(probe.deal, { exact: true }).count()) throw new Error('the owed view still lists the deal after its reward was paid');
        await shot(page, 'referrals-paid');
      },
    },
    {
      name: 'cleanup-referrals',
      async run() {
        await removeProbes();
        const { deals } = await gql(`{ deals(filter: { name: { in: ${JSON.stringify([probe.deal, probe.stillOwed])} } }) { totalCount } }`);
        if (deals.totalCount) throw new Error(`${deals.totalCount} probe deal(s) still live after cleanup`);
        const { people } = await gql(`{ people(filter: { name: { firstName: { in: ${JSON.stringify([probe.referrer, probe.lead])} } } }) { totalCount } }`);
        if (people.totalCount) throw new Error(`${people.totalCount} probe person(s) still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'referrals', order: 200, steps: referralsSteps };
