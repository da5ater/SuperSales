// Steps for splits (#73, #71; features/splits.md): a listing shared with a partner office at an agreed percent,
// logged on the listing's المشاركات tab; a deal on that listing and office taking that percent when its own is
// empty, and a realtor's usual share the same way, both written once so a later edit stays; and money paid out to
// the partner counted against its share, never as commission. Every probe name is unique per run and the last
// step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';

const SAMPLE_FLAT = 'a1a00000-0000-4000-8000-000002000001';
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const MONEY = '{ amountMicros currencyCode }';
const OWED_VIEW = 'لسه علينا للشركاء';

export const splitsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const realtor = { first: 'وسيط نسبة', last: `تجربة ${run}` };
  const probe = {
    office: `مكتب مشاركة تجربة ${run}`,
    listing: `عرض مشاركة تجربة ${run}`,
    deal: `صفقة مشاركة تجربة ${run}`,
    payout: `دفعة للشريك تجربة ${run}`,
  };
  const ids = { office: null, listing: null, share: null, oldShare: null, realtor: null, deal: null };
  const { graphql, metadata, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;
  const pounds = (money) => (money?.amountMicros === null || money?.amountMicros === undefined ? null : money.amountMicros / 1e6);
  const dealMoney = async () => {
    const summary = await runJob('deal-money');
    if (summary?.written === undefined || summary?.namedShares === undefined) throw new Error(`deal-money returned ${JSON.stringify(summary)}`);
    return summary;
  };
  const readDeal = async () => {
    const d = (await gql(`{ deals(filter: { id: { eq: "${ids.deal}" } }) { edges { node { partnerSharePercent realtorSharePercent
      partnerShareAmount ${MONEY} realtorShareAmount ${MONEY} partnerPaidAmount ${MONEY} partnerOwedAmount ${MONEY}
      sellerCollected ${MONEY} buyerCollected ${MONEY} } } } }`)).deals.edges[0].node;
    return {
      partnerPercent: d.partnerSharePercent, realtorPercent: d.realtorSharePercent, partnerShare: pounds(d.partnerShareAmount),
      realtorShare: pounds(d.realtorShareAmount), partnerPaid: pounds(d.partnerPaidAmount), partnerOwed: pounds(d.partnerOwedAmount),
      collected: (pounds(d.buyerCollected) ?? 0) + (pounds(d.sellerCollected) ?? 0),
    };
  };
  const expectDeal = async (want, after) => {
    const got = await readDeal();
    for (const [key, value] of Object.entries(want)) {
      if (got[key] !== value) throw new Error(`after ${after} the deal has ${key} ${JSON.stringify(got[key])}, expected ${JSON.stringify(value)} (${JSON.stringify(got)})`);
    }
  };
  const expectText = async (page, text, what) => {
    try { await page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 20000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const field = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).first();
  const expectField = async (page, name, value) => {
    try { await field(page, name).getByText(value, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`the ${name} field shows "${(await field(page, name).count()) ? await field(page, name).innerText() : '(no such field)'}", expected ${value}`); }
  };

  const removeProbes = async () => {
    const found = async (plural, filter) => (await gql(`{ ${plural}(filter: { ${filter}, ${ANY_STATE} }, first: 200) { edges { node { id deletedAt } } } }`))[plural].edges.map((e) => e.node);
    const remove = async (Plural, rows) => {
      const live = rows.filter((r) => !r.deletedAt).map((r) => r.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return rows.map((r) => r.id);
    };
    const offices = await found('companies', `name: { eq: ${JSON.stringify(probe.office)} }`);
    const listings = await found('listings', `name: { eq: ${JSON.stringify(probe.listing)} }`);
    const deals = await found('deals', `name: { eq: ${JSON.stringify(probe.deal)} }`);
    const touched = [
      ...(await remove('DealPayments', deals.length ? await found('dealPayments', `dealId: { in: ${JSON.stringify(deals.map((d) => d.id))} }`) : [])),
      ...(await remove('ListingShares', listings.length ? await found('listingShares', `listingId: { in: ${JSON.stringify(listings.map((l) => l.id))} }`) : [])),
      ...(await remove('Deals', deals)),
      ...(await remove('Listings', listings)),
      ...(await remove('Companies', offices)),
      ...(await remove('People', await found('people', `name: { firstName: { eq: ${JSON.stringify(realtor.first)} }, lastName: { eq: ${JSON.stringify(realtor.last)} } }`))),
    ];
    await removeEventsAbout(touched);
  };

  const steps = [
    {
      // A share made the way New makes it (saved empty, then given its listing, office and percent), and an older
      // one at another percent: the job names the new one "office ← listing", and the listing's المشاركات tab,
      // loaded fresh, lists both with their percents.
      name: 'splits-share-listing',
      async run({ page }) {
        ids.office = (await gql(`mutation { createCompany(data: { name: ${JSON.stringify(probe.office)}, relationship: PARTNER }) { id } }`)).createCompany.id;
        ids.listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(probe.listing)}, propertyId: "${SAMPLE_FLAT}", dealType: SALE,
          status: AVAILABLE, askingPrice: ${egp(1_000_000)} }) { id } }`)).createListing.id;
        ids.oldShare = (await gql(`mutation { createListingShare(data: { listingId: "${ids.listing}", officeId: "${ids.office}", sharePercent: 50,
          sharedAt: "${new Date(run - 20 * 86_400_000).toISOString()}" }) { id } }`)).createListingShare.id;
        ids.share = (await gql('mutation { createListingShare(data: {}) { id } }')).createListingShare.id;
        await gql(`mutation { updateListingShare(id: "${ids.share}", data: { listingId: "${ids.listing}", officeId: "${ids.office}", sharePercent: 40,
          sharedAt: "${new Date(run - 2 * 86_400_000).toISOString()}", notes: "اتفقنا في التليفون" }) { id } }`);
        await dealMoney();

        const named = `${probe.office} ← ${probe.listing}`;
        const shares = (await gql(`{ listingShares(filter: { listingId: { eq: "${ids.listing}" } }) { edges { node { id name } } } }`)).listingShares.edges.map((e) => e.node);
        if (shares.length !== 2 || shares.some((s) => s.name !== named)) throw new Error(`the job named the shares ${JSON.stringify(shares)}, expected both "${named}"`);
        const again = await dealMoney();
        if (again.namedShares !== 0) throw new Error(`a second run named ${again.namedShares} share(s) again`);

        await page.goto(`${FRONT}/object/listing/${ids.listing}`);
        await page.reload();
        await openTab(page, 'Shares', { shows: page.getByText(named).filter({ visible: true }).first() });
        await expectText(page, 'اتفقنا في التليفون', 'the newer share\'s note on the listing\'s المشاركات tab');
        await expectText(page, '40', 'the newer share\'s 40% on the المشاركات tab');
        await shot(page, 'splits-share-listing');

        // The office's own tab (pinned first on its page) lists what we shared with it.
        await page.goto(`${FRONT}/object/company/${ids.office}`);
        await page.reload();
        await expectText(page, named, 'the office\'s عروض اتشاركت معاه table lists the share');
        await shot(page, 'splits-share-office');
      },
    },
    {
      // A deal on that listing with that office and no partner percent, led by a realtor whose usual share is 30%:
      // a run fills 40 (the newest split, not the older 50) and 30. Sold at 1,000,000 at 1% a side, the partner gets
      // 40% of 20,000 and the realtor 30% of the 12,000 left. Both percents are then the deal's own: a person's edit
      // to 25 stays after the next run, and the shares follow it.
      name: 'splits-deal-fill',
      async run({ page }) {
        ids.realtor = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(realtor.first)}, lastName: ${JSON.stringify(realtor.last)} },
          realtorSharePercent: 30 }) { id } }`)).createPerson.id;
        ids.deal = (await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.deal)}, stage: CLOSED, dealType: SALE, listingId: "${ids.listing}",
          partnerOfficeId: "${ids.office}", realtorId: "${ids.realtor}", soldPrice: ${egp(1_000_000)} }) { id } }`)).createDeal.id;
        await dealMoney();
        await expectDeal({ partnerPercent: 40, realtorPercent: 30, partnerShare: 8_000, realtorShare: 3_600, partnerOwed: 8_000 }, 'the first run');

        await page.goto(`${FRONT}/object/deal/${ids.deal}`);
        await page.reload();
        await expectField(page, 'partnerShareAmount', '8k');
        await expectField(page, 'realtorShareAmount', '3.6k');
        await shot(page, 'splits-deal-fill');

        await gql(`mutation { updateDeal(id: "${ids.deal}", data: { partnerSharePercent: 25 }) { id } }`);
        await dealMoney();
        await expectDeal({ partnerPercent: 25, realtorPercent: 30, partnerShare: 5_000, realtorShare: 4_500 }, 'an edit of the partner percent to 25');

        await page.goto(`${FRONT}/object/person/${ids.realtor}`);
        await page.reload();
        await openTab(page, 'Client', { shows: page.getByText('Client details').filter({ visible: true }).first() });
        await expectField(page, 'realtorSharePercent', '30');
      },
    },
    {
      // Money we paid the partner: a دفعنا للشريك payment of 3,000 leaves 2,000 owed, counts as no commission
      // collected, and the deal shows in لسه علينا للشركاء, loaded fresh, until the rest is paid.
      name: 'splits-partner-payout',
      async run({ page }) {
        await gql(`mutation { createDealPayment(data: { name: ${JSON.stringify(probe.payout)}, dealId: "${ids.deal}", purpose: PARTNER_PAYOUT,
          amount: ${egp(3_000)}, paidAt: "${new Date().toISOString()}" }) { id } }`);
        await dealMoney();
        await expectDeal({ partnerPaid: 3_000, partnerOwed: 2_000, collected: 0 }, 'a 3,000 partner payout');

        const view = (await metadata(OURS, '{ getViews { id name } }')).getViews.find((v) => v.name === OWED_VIEW);
        if (!view) throw new Error(`no view ${OWED_VIEW}: is the app installed?`);
        await page.goto(`${FRONT}/objects/deals?viewId=${view.id}`);
        await page.reload();
        await expectText(page, probe.deal, 'the owed view lists the probe deal');
        await shot(page, 'splits-partner-owed');

        await gql(`mutation { createDealPayment(data: { name: ${JSON.stringify(probe.payout)}, dealId: "${ids.deal}", purpose: PARTNER_PAYOUT,
          amount: ${egp(2_000)}, paidAt: "${new Date().toISOString()}" }) { id } }`);
        await dealMoney();
        await expectDeal({ partnerPaid: 5_000, partnerOwed: 0 }, 'paying the rest');
        await page.reload();
        await expectText(page, 'Outstanding partner payments', 'the owed view after paying the rest');
        await page.waitForTimeout(1000);
        if (await page.getByText(probe.deal, { exact: true }).filter({ visible: true }).count()) throw new Error('the owed view still lists the deal after the partner was paid in full');
      },
    },
    {
      name: 'cleanup-splits',
      async run() {
        await removeProbes();
        const { deals } = await gql(`{ deals(filter: { name: { eq: ${JSON.stringify(probe.deal)} } }) { totalCount } }`);
        const { listingShares } = await gql(`{ listingShares(filter: { name: { like: ${JSON.stringify(`%${probe.listing}%`)} } }) { totalCount } }`);
        if (deals.totalCount || listingShares.totalCount) throw new Error('probe deals or shares still live after cleanup');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

const SRC = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'splits',
  order: 205,
  steps: splitsSteps,
  scope: [
    { glob: `${SRC}/objects/listing-share.object.ts`, why: 'the share object' },
    { glob: `${SRC}/indexes/listing-share-*.index.ts`, why: 'indexes on shares' },
    { glob: `${SRC}/page-layouts/listing-share-record-page.page-layout.ts`, why: 'the share page' },
    { glob: `${SRC}/fields/{shares-on-listing,listing-shares-on-company,person-realtor-share-percent,partner-paid-on-deal,partner-owed-on-deal}.field.ts`, why: 'split fields' },
    { glob: `${SRC}/views/{listing-shares,listing-shares-of-listing,listing-shares-of-office,deals-partner-owed,deal-fields,person-lead-fields}.view.ts`, why: 'split views' },
    { glob: `${SRC}/objects/{deal,deal-payment,listing}.object.ts`, why: 'its steps make deals, payments and listings' },
    { glob: `${SRC}/jobs/deal-money.ts`, why: 'fills splits and counts payouts' },
    { glob: `${SRC}/logic-functions/deal-money.logic-function.ts`, why: 'fills splits and counts payouts' },
    { glob: `${SRC}/page-layouts/{listing-record-page.page-layout,office-tab.page-layout-tab}.ts`, why: 'the المشاركات tab and the office table' },
  ],
};
