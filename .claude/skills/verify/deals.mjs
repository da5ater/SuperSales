// Steps for deals and viewings (features/deals.md): a Deal made with New and priced afterwards, a buyer payment
// added from the deal's الدفعات tab, the deal-money job's expected vs collected per side (on the page after a
// reload and through the API), a trashed payment dropping out, a seller-only deal, a viewing by video, the Area
// median moving with a closed deal, and the SUM of what is still owed. Every probe name is unique per run and
// the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const MONEY = '{ amountMicros currencyCode }';
const SAMPLE_BUYER = 'هالة (عينة)';

export const dealsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    area: `منطقة صفقات تجربة ${run}`,
    property: `عقار صفقة تجربة ${run}`,
    deal: `صفقة تجربة ${run}`,
    payment: `دفعة تجربة ${run}`,
    sellerOnly: `صفقة البايع بس تجربة ${run}`,
    ourDealPost: `بوست صفقة لينا تجربة ${run}`,
    viewing: `معاينة فيديو تجربة ${run}`,
  };
  const ids = { area: null, property: null, deal: null, payment: null, sellerOnly: null };
  const { graphql, metadata, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const pounds = (money) => (money?.amountMicros === null || money?.amountMicros === undefined ? null : money.amountMicros / 1e6);

  const idByName = async (plural, name) =>
    (await gql(`{ ${plural}(filter: { name: { eq: ${JSON.stringify(name)} } }) { edges { node { id } } } }`))[plural].edges[0]?.node.id ?? null;
  // A deal's terms and derived money as the API has them, money in pounds.
  const readDeal = async (id) => {
    const { deals } = await gql(`{ deals(filter: { id: { eq: "${id}" } }) { edges { node { buyerPercent sellerPercent soldPrice ${MONEY}
      buyerExpected ${MONEY} buyerCollected ${MONEY} buyerUncollected ${MONEY} buyerCollection
      sellerExpected ${MONEY} sellerCollected ${MONEY} sellerUncollected ${MONEY} sellerCollection
      commissionUncollected ${MONEY} commissionCollection pricePerM2 ${MONEY} } } } }`);
    const d = deals.edges[0].node;
    const side = (s) => ({ expected: pounds(d[`${s}Expected`]), collected: pounds(d[`${s}Collected`]), uncollected: pounds(d[`${s}Uncollected`]), status: d[`${s}Collection`] });
    return { buyerPercent: d.buyerPercent, sellerPercent: d.sellerPercent, soldPrice: pounds(d.soldPrice), buyer: side('buyer'), seller: side('seller'),
      uncollected: pounds(d.commissionUncollected), status: d.commissionCollection, pricePerM2: pounds(d.pricePerM2) };
  };
  const expectDeal = async (id, want, after) => {
    const got = await readDeal(id);
    for (const [key, value] of Object.entries(want)) {
      if (JSON.stringify(got[key]) !== JSON.stringify(value)) throw new Error(`after ${after} the API has ${key} ${JSON.stringify(got[key])}, expected ${JSON.stringify(value)}`);
    }
  };
  const dealMoney = async () => {
    const summary = await runJob('deal-money');
    if (summary?.written === undefined) throw new Error(`deal-money returned ${JSON.stringify(summary)}`);
    return summary;
  };
  const areaMedian = async () =>
    pounds((await gql(`{ area(filter: { id: { eq: "${ids.area}" } }) { medianPricePerM2 ${MONEY} } }`)).area.medianPricePerM2);

  const sidePanelField = (page, name) => page.locator(`[id*="side-panel"][id$="-${name}"]`).first();
  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const clickField = async (page, name) => {
    const field = sidePanelField(page, name);
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 20, box.y + box.height / 2);
  };
  const choose = async (page, name, option) => {
    await clickField(page, name);
    await page.getByRole('listbox').getByText(option, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
  };
  const typeMoney = async (page, name, amount, shown) => {
    await clickField(page, name);
    await page.getByPlaceholder('Currency').waitFor();
    await page.keyboard.type(String(amount));
    await page.keyboard.press('Enter');
    await sidePanelField(page, name).getByText(shown).first().waitFor();
  };
  const pickRelation = async (page, name, recordName) => {
    await page.locator(`[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-${name}-"]`).first().click();
    await page.keyboard.type(recordName);
    await page.getByRole('listbox').getByText(recordName, { exact: true }).click();
  };
  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  // Waits until a record page field shows `value`, else fails with what it shows.
  const expectField = async (page, name, value) => {
    const field = page.locator(`[id^="fields-"][id$="-${name}"]`).first();
    try { await field.getByText(value, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`the ${name} field shows "${(await field.count()) ? await field.innerText() : '(no such field)'}", expected ${value}`); }
  };
  const openMenu = async (page, label, urlPart) => {
    await page.getByText(label, { exact: true }).first().click();
    await page.waitForURL(new RegExp(`/objects/${urlPart}`));
  };
  // New on a list page: Twenty saves the record empty, then the name typed into it.
  const createFromIndex = async (page, labelSingular, placeholder, name) => {
    const created = page.waitForResponse((r) => r.url().endsWith('/graphql') && /"operationName":"CreateOne/.test(r.request().postData() ?? ''));
    await page.getByRole('button', { name: `Create new ${labelSingular}` }).click();
    await created;
    await page.getByPlaceholder(placeholder).waitFor();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
  };
  const openDeal = async (page, id) => {
    await page.goto(`${FRONT}/object/deal/${id}`);
    await page.reload(); // every value is read back from the server
    await expectText(page, 'جانب المشتري', 'the deal page after a reload');
  };

  // Soft-deletes the probes and their events through the API; safe to run twice or with nothing created.
  const removeProbes = async () => {
    const remove = async (plural, Plural, names) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { name: { in: ${JSON.stringify(names)} }, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const touched = [
      ...(await remove('dealPayments', 'DealPayments', [probe.payment])),
      ...(await remove('deals', 'Deals', [probe.deal, probe.sellerOnly])),
      ...(await remove('viewings', 'Viewings', [probe.viewing])),
      ...(await remove('sightings', 'Sightings', [probe.ourDealPost])),
      ...(await remove('properties', 'Properties', [probe.property])),
      ...(await remove('areas', 'Areas', [probe.area])),
    ];
    await removeEventsAbout(touched);
  };

  const steps = [
    {
      // New on الصفقات saves an empty deal: 1% from each side, unpriced, and the job is fine with it. Its sold
      // price and property come afterwards, in the side panel.
      name: 'deals-create',
      async run({ page }) {
        ({ createArea: { id: ids.area } } = await gql(`mutation { createArea(data: { name: ${JSON.stringify(probe.area)} }) { id } }`));
        ({ createProperty: { id: ids.property } } = await gql(`mutation { createProperty(data: { name: ${JSON.stringify(probe.property)},
          areaId: "${ids.area}", sizeM2: 100 }) { id } }`));

        await openMenu(page, 'الصفقات', 'deals');
        await createFromIndex(page, 'صفقة', 'الصفقة', probe.deal);
        await expectText(page, probe.deal, 'the new deal in its side panel');
        ids.deal = await idByName('deals', probe.deal);
        if (!ids.deal) throw new Error(`the server has no deal named ${probe.deal}`);
        await dealMoney();
        await expectDeal(ids.deal, { buyerPercent: 1, sellerPercent: 1, status: 'UNPRICED', buyer: { expected: null, collected: 0, uncollected: null, status: 'UNPRICED' } }, 'New and a run');

        await typeMoney(page, 'soldPrice', 2_000_000, '2m');
        await pickRelation(page, 'property', probe.property);
        await page.getByRole('button', { name: 'Close side panel' }).click();
        await dealMoney();
        await expectDeal(ids.deal, {
          soldPrice: 2_000_000,
          buyer: { expected: 20_000, collected: 0, uncollected: 20_000, status: 'UNPAID' },
          seller: { expected: 20_000, collected: 0, uncollected: 20_000, status: 'UNPAID' },
          uncollected: 40_000,
          pricePerM2: 20_000,
        }, 'the sold price and a run');
        await shot(page, 'deals-create');
      },
    },
    {
      // Add New on the deal's الدفعات tab makes a payment of this deal; the next run counts it on the buyer side.
      name: 'deals-buyer-payment',
      async run({ page }) {
        await openDeal(page, ids.deal);
        // The fields sit in a column of their own on a wide page, so the first tab, الدفعات, is open already.
        await page.getByText('الدفعات', { exact: true }).filter({ visible: true }).first().click();
        const add = page.getByText('Add New', { exact: true }).last();
        await add.waitFor({ state: 'visible' });
        const box = await add.boundingBox();
        await page.mouse.click(box.x + 10, box.y + box.height / 2);
        await page.getByPlaceholder('الدفعة').waitFor();
        await page.keyboard.type(probe.payment);
        await page.keyboard.press('Enter');
        await expectText(page, probe.payment, 'the new payment in its side panel');
        await choose(page, 'purpose', 'عمولة من المشتري');
        await typeMoney(page, 'amount', 5_000, '5k');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        ids.payment = await idByName('dealPayments', probe.payment);
        const { dealPayments } = await gql(`{ dealPayments(filter: { id: { eq: "${ids.payment}" } }) { edges { node { dealId purpose amount ${MONEY} } } } }`);
        const saved = dealPayments.edges[0]?.node;
        if (saved?.dealId !== ids.deal || saved.purpose !== 'BUYER_COMMISSION' || pounds(saved.amount) !== 5_000) {
          throw new Error(`the server has the payment as ${JSON.stringify(saved)}`);
        }

        await dealMoney();
        await expectDeal(ids.deal, { buyer: { expected: 20_000, collected: 5_000, uncollected: 15_000, status: 'PARTIAL' }, uncollected: 35_000, status: 'PARTIAL' }, 'the payment and a run');
        await openDeal(page, ids.deal);
        await expectField(page, 'buyerExpected', '20k');
        await expectField(page, 'buyerCollected', '5k');
        await expectField(page, 'buyerUncollected', '15k');
        await expectField(page, 'buyerCollection', 'دفع جزء');
        await expectField(page, 'sellerCollection', 'مدفعش');
        await shot(page, 'deals-buyer-payment');
        const again = await dealMoney();
        if (again.written !== 0) throw new Error(`a second deal-money run wrote ${again.written} deals; it must write none`);
      },
    },
    {
      // A trashed payment counts no more: collected drops on the next run.
      name: 'deals-trash-payment',
      async run({ page }) {
        await gql(`mutation { deleteDealPayment(id: "${ids.payment}") { id } }`);
        await dealMoney();
        await expectDeal(ids.deal, { buyer: { expected: 20_000, collected: 0, uncollected: 20_000, status: 'UNPAID' }, status: 'UNPAID' }, 'trashing the payment');
        await openDeal(page, ids.deal);
        await expectField(page, 'buyerCollection', 'مدفعش');
        await shot(page, 'deals-trash-payment');
      },
    },
    {
      // Buyer at 0%: we take nothing from that side, so it reads مش واخدين منه.
      name: 'deals-seller-only',
      async run({ page }) {
        ({ createDeal: { id: ids.sellerOnly } } = await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.sellerOnly)}, buyerPercent: 0,
          sellerPercent: 2.5, soldPrice: { amountMicros: ${1_000_000 * 1e6}, currencyCode: "EGP" } }) { id } }`));
        await dealMoney();
        await expectDeal(ids.sellerOnly, {
          buyer: { expected: 0, collected: 0, uncollected: 0, status: 'NOT_DUE' },
          seller: { expected: 25_000, collected: 0, uncollected: 25_000, status: 'UNPAID' },
          status: 'UNPAID',
        }, 'a run');
        await openDeal(page, ids.sellerOnly);
        await expectField(page, 'buyerCollection', 'مش واخدين منه');
        await expectField(page, 'sellerExpected', '25k');
        await shot(page, 'deals-seller-only');
      },
    },
    {
      name: 'deals-viewing-video',
      async run({ page }) {
        await openMenu(page, 'المعاينات', 'viewings');
        await createFromIndex(page, 'معاينة', 'المعاينة', probe.viewing);
        await expectText(page, probe.viewing, 'the new viewing in its side panel');
        await choose(page, 'mode', 'فيديو');
        await pickRelation(page, 'buyer', SAMPLE_BUYER);
        await page.getByRole('button', { name: 'Close side panel' }).click();
        const id = await idByName('viewings', probe.viewing);
        await page.goto(`${FRONT}/object/viewing/${id}`);
        await page.reload();
        await expectText(page, SAMPLE_BUYER, 'the viewing page shows its buyer after a reload');
        await expectField(page, 'mode', 'فيديو');
        await expectField(page, 'status', 'محجوزة');
        const { viewings } = await gql(`{ viewings(filter: { id: { eq: "${id}" } }) { edges { node { mode status buyer { name { firstName } } } } } }`);
        const v = viewings.edges[0].node;
        if (v.mode !== 'VIDEO' || v.status !== 'BOOKED' || !v.buyer) throw new Error(`the API has the viewing as ${JSON.stringify(v)}`);
        await shot(page, 'deals-viewing-video');
      },
    },
    {
      // The probe property's area: our sale at 20,000 per m² is its median, and the OUR_DEAL post someone logged
      // for the same sale at 30,000 per m² is not counted twice. Once the deal falls through, only the post counts.
      name: 'deals-area-median',
      async run() {
        await gql(`mutation { createSighting(data: { name: ${JSON.stringify(probe.ourDealPost)}, propertyId: "${ids.property}", source: OUR_DEAL,
          dealType: SALE, priceUnit: TOTAL, price: { amountMicros: ${3_000_000 * 1e6}, currencyCode: "EGP" }, seenAt: "${new Date().toISOString()}" }) { id } }`);
        await runJob('area-price-rollup');
        if ((await areaMedian()) !== 20_000) throw new Error(`with the deal the area median is ${await areaMedian()}, expected 20000 (the deal, its OUR_DEAL post dropped)`);
        await gql(`mutation { updateDeal(id: "${ids.deal}", data: { stage: FELL_THROUGH }) { id } }`);
        await runJob('area-price-rollup');
        if ((await areaMedian()) !== 30_000) throw new Error(`with the deal fallen through the area median is ${await areaMedian()}, expected 30000 (the post alone)`);
      },
    },
    {
      // What is still owed, summed in the footer of عمولة لسه ما اتحصلتش (a SUM over a CURRENCY field), matches the
      // API's sum over the same filter.
      name: 'deals-uncollected-sum',
      async run({ page }) {
        const { deals } = await gql(`{ deals(filter: { commissionUncollected: { amountMicros: { gte: 1000000 } }, stage: { neq: FELL_THROUGH } }) {
          totalCount sumCommissionUncollectedAmountMicros } }`);
        const sum = deals.sumCommissionUncollectedAmountMicros / 1e6;
        // By its id: the index view and the menu item are both called الصفقات, so the picker text is ambiguous.
        const view = (await metadata(OURS, '{ getViews { id name } }')).getViews.find((v) => v.name === 'عمولة لسه ما اتحصلتش');
        await page.goto(`${FRONT}/objects/deals?viewId=${view.id}`);
        await page.reload();
        await expectText(page, probe.sellerOnly, 'the uncollected view lists the seller-only probe after a reload');
        if (await page.getByText(probe.deal, { exact: true }).count()) throw new Error('the uncollected view lists a deal that fell through');
        // Twenty's short amount format: 83000 reads 83k, 1250000 reads 1.3m.
        const short = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n));
        const footer = page.getByText(/^Sum of العمولة الباقية/).filter({ visible: true }).first().locator('xpath=..');
        try { await footer.getByText(short(sum), { exact: true }).waitFor({ timeout: 15000 }); }
        catch { throw new Error(`the footer under العمولة الباقية reads "${await footer.innerText().catch(() => '(none)')}", the API sums ${short(sum)}`); }
        console.log(`     ${deals.totalCount} deals owe ${sum} EGP: API sum and view footer agree (${short(sum)})`);
        await shot(page, 'deals-uncollected-sum');
      },
    },
    {
      name: 'cleanup-deals',
      async run() {
        await removeProbes();
        const left = (await gql(`{ deals(filter: { name: { in: ${JSON.stringify([probe.deal, probe.sellerOnly])} } }) { totalCount } }`)).deals.totalCount;
        if (left) throw new Error(`${left} probe deal(s) still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};
