// Steps for buyer money (#60, features/buyer-money.md): a buyer's money ready or tied to a sale (linked to the
// seller lead, shown both ways), visit now or videos only, and the down payment and installment years they can
// manage, set on the العميل tab; an installments wish with no caps of its own matches only listings whose down
// payment and years fit that money, and an edit of the buyer's money is picked up by the five-minute job.
// Probes: one buyer, one seller, one wish for any type in وسط البلد, and listings on the sample flat. Every probe
// name is unique per run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';

const SAMPLE = {
  areaCenter: 'a1a00000-0000-4000-8000-000001000001',
  flat: 'a1a00000-0000-4000-8000-000002000001',
};
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const PLURAL = { Match: 'Matches', WishArea: 'WishAreas', Wish: 'Wishes', Listing: 'Listings', Person: 'People' };

export const buyerMoneySteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const buyer = { first: 'هالة', last: `تجربة ${run}` };
  const seller = { first: 'عادل', last: `تجربة ${run}` };
  const probe = {
    buyer: `${buyer.first} ${buyer.last}`,
    seller: `${seller.first} ${seller.last}`,
    wish: `طلب تقسيط تجربة ${run}`,
    // 1M flats in installments: 20% down over 5 years, 10% over 5, 10% over 3.
    highDown: `عرض مقدم 20 تجربة ${run}`,
    fits: `عرض مقدم 10 تجربة ${run}`,
    short: `عرض 3 سنين تجربة ${run}`,
  };
  const LISTINGS = [probe.highDown, probe.fits, probe.short];
  const { graphql, untilSaved, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const ids = { buyer: null, seller: null, wish: null, listings: {} };
  const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;

  const runMatch = async () => {
    const summary = await runJob('match-recent', {});
    if (!summary || summary.created === undefined) throw new Error(`match-recent returned ${JSON.stringify(summary)}`);
    return summary;
  };
  // A listing whose readiness function has saved its checklist (that save bumps updatedAt; see leads.mjs).
  const createListing = async (name, { downShare, years }) => {
    const { id } = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(name)}, propertyId: "${SAMPLE.flat}", dealType: SALE,
      status: AVAILABLE, askingPrice: ${egp(1_000_000)}, downPaymentPercent: ${downShare}, installmentYears: ${years} }) { id } }`)).createListing;
    for (const end = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 500))) {
      const node = (await gql(`{ listings(filter: { id: { eq: "${id}" } }) { edges { node { viviaReady viviaMissing } } } }`)).listings.edges[0].node;
      if (node.viviaReady || node.viviaMissing?.length) break;
      if (Date.now() > end) throw new Error(`readiness never saved listing ${name}`);
    }
    ids.listings[name] = id;
    return id;
  };
  const matchedListings = async () =>
    new Set(
      (await gql(`{ matches(filter: { buyerId: { eq: "${ids.buyer}" } }, first: 200) { edges { node { listingId } } } }`)).matches.edges
        .map((e) => e.node.listingId)
        .filter((id) => Object.values(ids.listings).includes(id)),
    );
  const expectMatched = async (want, when) => {
    const got = await matchedListings();
    const names = (set) => LISTINGS.filter((name) => set.has(ids.listings[name]));
    const wantSet = new Set(want.map((name) => ids.listings[name]));
    if (names(got).join('|') !== names(wantSet).join('|')) throw new Error(`${when}: the buyer matched ${JSON.stringify(names(got))}, expected ${JSON.stringify(want)}`);
  };

  const recordField = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).filter({ visible: true }).first();
  // In Arabic RTL a field's value sits at the right end of its box, so click near the box's start.
  const chooseOnRecord = async (page, name, option) => {
    const field = recordField(page, name);
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 40, box.y + box.height / 2);
    await page.getByRole('listbox').getByText(option, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
  };
  const openLeadTab = async (page, id, shows) => {
    await page.goto(`${FRONT}/object/person/${id}`);
    await openTab(page, 'العميل', { shows: page.getByText(shows, { exact: true }).filter({ visible: true }).first() });
  };
  const expectText = async (page, text, what) => {
    try { await page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 20000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };

  const removeProbes = async () => {
    const found = async (plural, filter) => (await gql(`{ ${plural}(filter: ${filter}, first: 200) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
    const remove = async (singular, targets) => {
      if (targets.length) await gql(`mutation { delete${PLURAL[singular]}(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
    };
    const where = async (plural, field, values) => (values.length ? found(plural, `{ ${field}: { in: ${JSON.stringify(values)} }, ${ANY_STATE} }`) : []);
    const byName = ({ first, last }) => `{ name: { firstName: { eq: ${JSON.stringify(first)} }, lastName: { eq: ${JSON.stringify(last)} } } }`;
    const people = await found('people', `{ or: [${byName(buyer)}, ${byName(seller)}], ${ANY_STATE} }`);
    const listings = await found('listings', `{ name: { in: ${JSON.stringify(LISTINGS)} }, ${ANY_STATE} }`);
    const wishes = await found('wishes', `{ name: { eq: ${JSON.stringify(probe.wish)} }, ${ANY_STATE} }`);
    // Wishes and listings first: a match job restores a trashed Match whose wish and offer are live.
    await remove('Wish', wishes);
    await remove('WishArea', await where('wishAreas', 'wishId', wishes));
    await remove('Listing', listings);
    const matches = [...new Set([...(await where('matches', 'listingId', listings)), ...(await where('matches', 'buyerId', people))])];
    await remove('Match', matches);
    await remove('Person', people);
    await removeEventsAbout([...people, ...listings, ...wishes, ...matches]);
  };

  const steps = [
    {
      name: 'buyer-money-fields',
      async run({ page }) {
        ids.buyer = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(buyer.first)}, lastName: ${JSON.stringify(buyer.last)} },
          buyerStage: QUALIFIED }) { id } }`)).createPerson.id;
        ids.seller = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(seller.first)}, lastName: ${JSON.stringify(seller.last)} },
          sellerStage: QUALIFIED }) { id } }`)).createPerson.id;
        await openLeadTab(page, ids.buyer, 'الفلوس');
        await chooseOnRecord(page, 'moneyReadiness', 'لازم يبيع الأول');
        await untilSaved('people', ids.buyer, 'moneyReadiness', { moneyReadiness: 'MUST_SELL_FIRST' });
        await untilSaved('people', ids.buyer, 'sellFirstLeadId', { sellFirstLeadId: null });
        const pickSeller = page.locator('button').filter({ hasText: 'اختار البائع' });
        await pickSeller.scrollIntoViewIfNeeded();
        if (!await pickSeller.evaluate((el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.tabIndex >= 0))
          throw new Error('the empty sale has no visible, keyboard-accessible seller button');
        await shot(page, 'buyer-money-empty-sale');
        const context = page.getByTestId('buyer-context');
        const sale = context.getByTestId('buyer-sale');
        await openLeadTab(page, ids.buyer, 'الفلوس');
        await sale.getByText('سجّل متابعة النهارده', { exact: true }).click();
        await context.getByText(/المتابعة الجاية ·/).waitFor({ state: 'visible' });
        const appointment = (await gql(`{ people(filter: { id: { eq: "${ids.buyer}" } }) { edges { node { followUpAt } } } }`)).people.edges[0].node.followUpAt;
        if (!appointment) throw new Error('the buyer has no saved follow-up');
        await openLeadTab(page, ids.buyer, 'الفلوس');
        await sale.getByText(/البائع مش معروف/).waitFor({ state: 'visible' });
        if (await sale.getByText('سجّل متابعة النهارده').count()) throw new Error('a second appointment was offered');
        await shot(page, 'buyer-money-follow-up');
        await pickSeller.press('Enter');
        const sellerPicker = page.locator('[role="listbox"][id^="record-field-card-relation-picker:"][id*="-sellFirstLead:"][id$="-options"]');
        await sellerPicker.locator('input').fill(String(run));
        await sellerPicker.getByText(probe.seller, { exact: true }).click();
        await untilSaved('people', ids.buyer, 'sellFirstLeadId', { sellFirstLeadId: ids.seller });
        await chooseOnRecord(page, 'viewingMode', 'فيديوهات بس');
        await untilSaved('people', ids.buyer, 'viewingMode', { viewingMode: 'VIDEOS_ONLY' });
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: {
          downPaymentAffordable: ${egp(150_000)}, installmentYearsNeeded: 5 }) { id } }`);

        await openLeadTab(page, ids.buyer, 'الفلوس');
        for (const [name, shown] of [['moneyReadiness', 'لازم يبيع الأول'], ['viewingMode', 'فيديوهات بس'], ['installmentYearsNeeded', '5']]) {
          const text = await recordField(page, name).innerText();
          if (!text.includes(shown)) throw new Error(`the buyer's ${name} shows "${text}" after a reload, expected ${shown}`);
        }
        const down = await recordField(page, 'downPaymentAffordable').innerText();
        if (!/150/.test(down)) throw new Error(`the buyer's down payment shows "${down}", expected 150,000`);
        await expectText(page, 'البيعة اللي مستنيها', "the البيعة اللي مستنيها card on the buyer's العميل tab");
        await expectText(page, probe.seller, "the seller lead on the buyer's العميل tab");
        await page.getByText(probe.seller).filter({ visible: true }).first().scrollIntoViewIfNeeded();
        await shot(page, 'buyer-money-buyer-tab');

        await untilSaved('people', ids.buyer, 'followUpAt', { followUpAt: appointment });
        await sale.getByText(probe.seller, { exact: true }).click();
        await page.waitForURL((url) => url.pathname.endsWith(`/object/person/${ids.seller}`));
        await openTab(page, 'العميل', { shows: page.getByText('مشترين مستنيين بيعته', { exact: true }).first() });
        await expectText(page, 'مشترين مستنيين بيعته', "the مشترين مستنيين بيعته card on the seller's العميل tab");
        await expectText(page, probe.buyer, "the waiting buyer on the seller's العميل tab");
        await page.getByText(probe.buyer).filter({ visible: true }).first().scrollIntoViewIfNeeded();
        await shot(page, 'buyer-money-seller-tab');
      },
    },
    {
      // An installments wish with no caps of its own matches by the buyer's money: at 150,000 down and 5 years,
      // only the 10% over 5 years listing; raised to 250,000 on the lead, the next five-minute run adds the 20% one.
      // The 3-year listing never fits.
      name: 'buyer-money-match',
      async run() {
        await createListing(probe.highDown, { downShare: 0.2, years: 5 });
        await createListing(probe.fits, { downShare: 0.1, years: 5 });
        await createListing(probe.short, { downShare: 0.1, years: 3 });
        ids.wish = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(probe.wish)}, buyerId: "${ids.buyer}", dealType: SALE, status: ACTIVE,
          budgetMin: ${egp(500_000)}, budgetMax: ${egp(2_000_000)}, paymentMode: INSTALLMENTS }) { id } }`)).createWish.id;
        await gql(`mutation { createWishArea(data: { wishId: "${ids.wish}", areaId: "${SAMPLE.areaCenter}" }) { id } }`);
        await runMatch();
        await expectMatched([probe.fits], 'at 150,000 down and 5 years');

        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { downPaymentAffordable: ${egp(250_000)} }) { id } }`);
        await runMatch();
        await expectMatched([probe.highDown, probe.fits], 'after the down payment on the lead went up to 250,000');
      },
    },
    {
      name: 'cleanup-buyer-money',
      async run() {
        await removeProbes();
        const made = [ids.buyer, ids.seller].filter(Boolean);
        if (!made.length) return;
        const left = await gql(`{ people(filter: { id: { in: ${JSON.stringify(made)} } }) { totalCount } }`);
        if (left.people.totalCount) throw new Error('probe people are still live after cleanup');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'buyer-money', order: 210, steps: buyerMoneySteps };
