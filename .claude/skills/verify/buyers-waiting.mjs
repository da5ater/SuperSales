// Steps for مستنيين ده (#66, features/buyers-waiting.md): the Listing and Property pages say how many buyers are
// looking for exactly this, from the Matches the match job made, and name them. Probes: an area of their own (so
// the probe buyers match no sample offer and no sample buyer matches the probe offers), a property there with one
// listing and one sighting at 1.5M, three buyers with a wish for any type there at 1M to 2M (one of them lost),
// and the match job run once. Every probe name is unique per run and the last step soft-deletes them with every
// Match of theirs: a Match left behind stays in القرارات and crowds out other steps' decisions.
import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const PLURAL = { Match: 'Matches', WishArea: 'WishAreas', Wish: 'Wishes', Listing: 'Listings', Sighting: 'Sightings', Property: 'Properties', Area: 'Areas', Person: 'People' };
const OPEN = ['NEW', 'OFFERED', 'INTERESTED'];

// The page's headline for a count; the same words as headline() in src/front-components/buyers-waiting.tsx.
const headline = (count) => {
  if (count === 0) return 'مفيش مشتري مستني حاجة زي دي دلوقتي';
  if (count === 1) return 'مشتري واحد بيدوّر على حاجة زي دي بالظبط';
  if (count === 2) return 'مشتريين بيدوّروا على حاجة زي دي بالظبط';
  return `${count} ${count <= 10 ? 'مشترين' : 'مشتري'} بيدوّروا على حاجة زي دي بالظبط`;
};

export const buyersWaitingSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const last = `انتظار تجربة ${run}`;
  const probe = {
    area: `منطقة مستنيين تجربة ${run}`,
    property: `عقار مستنيينه تجربة ${run}`,
    listing: `عرض مستنيينه تجربة ${run}`,
    sighting: `ظهور مستنيينه تجربة ${run}`,
    buyers: { first: 'مشتري أول', second: 'مشتري تاني', lost: 'مشتري ضايع' },
  };
  const { graphql, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const ids = { area: null, property: null, listing: null, sighting: null, buyers: {}, wishes: [] };
  const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;

  // The buyers the page should show, read straight from the server: distinct buyers of the offers' open matches
  // whose offer is live (an AVAILABLE listing, a sighting seen within 30 days), whose wish is active and who are
  // not lost.
  const expectedBuyers = async (field, offerIds) => {
    const rows = (await gql(`{ matches(filter: { ${field}: { in: ${JSON.stringify(offerIds)} } }, first: 200) { edges { node {
      status buyer { id buyerStage } wish { status } listing { status } sighting { seenAt } } } } }`)).matches.edges.map((e) => e.node);
    const live = (m) => (m.listing ? m.listing.status === 'AVAILABLE' : m.sighting ? Date.now() - Date.parse(m.sighting.seenAt) <= 30 * 86_400_000 : false);
    return new Set(rows.filter((m) => m.buyer && m.buyer.buyerStage !== 'LOST' && m.wish?.status === 'ACTIVE' && OPEN.includes(m.status) && live(m)).map((m) => m.buyer.id));
  };
  const widget = (page) => page.locator('[data-testid="buyers-waiting"]').filter({ visible: true }).first();
  const chip = (page, first) => widget(page).locator('[data-testid="buyers-waiting-buyer"]').filter({ hasText: `${first} ${last}` });
  // A record page loaded fresh from the server, its widget past loading, reading `count` buyers.
  const openWidget = async (page, object, id, count) => {
    await page.goto(`${FRONT}/object/${object}/${id}`);
    const headlineText = widget(page).locator('[data-testid="buyers-waiting-count"]');
    try { await headlineText.waitFor({ state: 'visible', timeout: 30000 }); }
    catch { throw new Error(`expected: مستنيين ده on the ${object} page (error shown: ${await widget(page).locator('[data-testid="buyers-waiting-error"]').count()})`); }
    const got = (await headlineText.innerText()).trim();
    if (got !== headline(count)) throw new Error(`the ${object} page says "${got}", expected "${headline(count)}"`);
    const chips = await widget(page).locator('[data-testid="buyers-waiting-buyer"]').count();
    if (chips !== count) throw new Error(`the ${object} page lists ${chips} buyers, expected ${count}`);
  };
  const expectChip = async (page, first, shown, where) => {
    const n = await chip(page, first).count();
    if (shown && n !== 1) throw new Error(`expected ${first} once on the ${where}, found ${n}`);
    if (!shown && n !== 0) throw new Error(`${first} is on the ${where} but should not be`);
  };

  const removeProbes = async () => {
    const found = async (plural, filter) => (await gql(`{ ${plural}(filter: ${filter}, first: 200) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
    const remove = async (singular, targets) => {
      if (targets.length) await gql(`mutation { delete${PLURAL[singular]}(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
    };
    // Twenty refuses an empty "in" list.
    const where = async (plural, field, values) => (values.length ? found(plural, `{ ${field}: { in: ${JSON.stringify(values)} }, ${ANY_STATE} }`) : []);
    const people = await found('people', `{ name: { lastName: { eq: ${JSON.stringify(last)} } }, ${ANY_STATE} }`);
    const wishes = await where('wishes', 'buyerId', people);
    const areas = await found('areas', `{ name: { eq: ${JSON.stringify(probe.area)} }, ${ANY_STATE} }`);
    const properties = await found('properties', `{ name: { eq: ${JSON.stringify(probe.property)} }, ${ANY_STATE} }`);
    const listings = await where('listings', 'propertyId', properties);
    const sightings = await where('sightings', 'propertyId', properties);
    // Wishes and offers first: a match job restores a trashed Match whose wish and offer are live.
    await remove('Wish', wishes);
    await remove('WishArea', await where('wishAreas', 'wishId', wishes));
    await remove('Listing', listings);
    await remove('Sighting', sightings);
    const matches = [...new Set([
      ...(await where('matches', 'listingId', listings)),
      ...(await where('matches', 'sightingId', sightings)),
      ...(await where('matches', 'buyerId', people)),
    ])];
    await remove('Match', matches);
    await remove('Property', properties);
    await remove('Area', areas);
    await remove('Person', people);
    await removeEventsAbout([...people, ...wishes, ...listings, ...sightings, ...properties, ...areas, ...matches]);
  };

  const steps = [
    {
      // Two buyers whose wishes fit the listing show on its page, by name, with the right count; the lost buyer,
      // whose wish fits as well, does not. A buyer's chip opens their page.
      name: 'buyers-waiting-listing',
      async run({ page }) {
        ({ createArea: { id: ids.area } } = await gql(`mutation { createArea(data: { name: ${JSON.stringify(probe.area)} }) { id } }`));
        ({ createProperty: { id: ids.property } } = await gql(`mutation { createProperty(data: { name: ${JSON.stringify(probe.property)},
          areaId: "${ids.area}", propertyType: APARTMENT, sizeM2: 120 }) { id } }`));
        ({ createListing: { id: ids.listing } } = await gql(`mutation { createListing(data: { name: ${JSON.stringify(probe.listing)},
          propertyId: "${ids.property}", dealType: SALE, status: AVAILABLE, askingPrice: ${egp(1_500_000)} }) { id } }`));
        ({ createSighting: { id: ids.sighting } } = await gql(`mutation { createSighting(data: { name: ${JSON.stringify(probe.sighting)},
          propertyId: "${ids.property}", source: FACEBOOK_GROUP, dealType: SALE, priceUnit: TOTAL, price: ${egp(1_500_000)},
          seenAt: "${new Date().toISOString()}" }) { id } }`));
        for (const [key, first] of Object.entries(probe.buyers)) {
          const stage = key === 'lost' ? 'LOST' : 'QUALIFIED';
          const buyer = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(first)}, lastName: ${JSON.stringify(last)} },
            buyerStage: ${stage} }) { id } }`)).createPerson.id;
          ids.buyers[key] = buyer;
          const wish = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(`طلب ${first} ${last}`)}, buyerId: "${buyer}", dealType: SALE,
            status: ACTIVE, budgetMin: ${egp(1_000_000)}, budgetMax: ${egp(2_000_000)}, paymentMode: EITHER }) { id } }`)).createWish.id;
          await gql(`mutation { createWishArea(data: { wishId: "${wish}", areaId: "${ids.area}" }) { id } }`);
          ids.wishes.push(wish);
        }
        const summary = await runJob('match-recent', {});
        if (!summary || summary.created === undefined) throw new Error(`match-recent returned ${JSON.stringify(summary)}`);

        const waiting = await expectedBuyers('listingId', [ids.listing]);
        if (waiting.size !== 2 || !waiting.has(ids.buyers.first) || !waiting.has(ids.buyers.second)) {
          throw new Error(`the match job did not match the probe buyers as planned: ${JSON.stringify([...waiting])}`);
        }
        await openWidget(page, 'listing', ids.listing, waiting.size);
        await expectChip(page, probe.buyers.first, true, 'listing page');
        await expectChip(page, probe.buyers.second, true, 'listing page');
        await expectChip(page, probe.buyers.lost, false, 'listing page');
        if (await chip(page, probe.buyers.first).locator('bdi').count() !== 1) throw new Error("the buyer's name is not inside <bdi>");
        await shot(page, 'buyers-waiting-listing');
        await chip(page, probe.buyers.first).click();
        await page.waitForURL(`**/object/person/${ids.buyers.first}`, { timeout: 15000 });
      },
    },
    {
      // The first buyer says no to the listing (مش مهتم on the Match): they leave the listing's count, but stay
      // on the property's, since the sighting of the same property still waits for them. The property counts
      // each buyer once across its listing and sighting.
      name: 'buyers-waiting-property',
      async run({ page }) {
        const [match] = (await gql(`{ matches(filter: { listingId: { eq: "${ids.listing}" }, buyerId: { eq: "${ids.buyers.first}" } }) { edges { node { id } } } }`))
          .matches.edges.map((e) => e.node);
        if (!match) throw new Error("the first buyer's match of the listing is gone");
        await gql(`mutation { updateMatch(id: "${match.id}", data: { status: NOT_INTERESTED }) { id } }`);

        const onListing = await expectedBuyers('listingId', [ids.listing]);
        await openWidget(page, 'listing', ids.listing, onListing.size);
        await expectChip(page, probe.buyers.first, false, 'listing page after مش مهتم');
        await expectChip(page, probe.buyers.second, true, 'listing page after مش مهتم');

        const onProperty = new Set([...(await expectedBuyers('listingId', [ids.listing])), ...(await expectedBuyers('sightingId', [ids.sighting]))]);
        if (!onProperty.has(ids.buyers.first)) throw new Error('the match job did not match the first buyer to the sighting');
        await openWidget(page, 'property', ids.property, onProperty.size);
        await expectChip(page, probe.buyers.first, true, 'property page');
        await expectChip(page, probe.buyers.second, true, 'property page');
        await expectChip(page, probe.buyers.lost, false, 'property page');
        await shot(page, 'buyers-waiting-property');

        // The listing sells: nobody waits on it any more, while the property still counts its sighting's buyers.
        await gql(`mutation { updateListing(id: "${ids.listing}", data: { status: SOLD }) { id } }`);
        if ((await expectedBuyers('listingId', [ids.listing])).size !== 0) throw new Error('the server still has waiting buyers on a sold listing');
        await openWidget(page, 'listing', ids.listing, 0);
        const afterSale = await expectedBuyers('sightingId', [ids.sighting]);
        await openWidget(page, 'property', ids.property, afterSale.size);
        await expectChip(page, probe.buyers.first, true, 'property page after the sale');
        await expectChip(page, probe.buyers.second, true, 'property page after the sale');
      },
    },
    {
      name: 'cleanup-buyers-waiting',
      async run() {
        await removeProbes();
        const left = await gql(`{ people(filter: { name: { lastName: { eq: ${JSON.stringify(last)} } } }) { totalCount } }`);
        if (left.people.totalCount) throw new Error('probe buyers are still live after cleanup');
        const buyers = Object.values(ids.buyers).filter(Boolean);
        const matches = buyers.length ? await gql(`{ matches(filter: { buyerId: { in: ${JSON.stringify(buyers)} } }) { totalCount } }`) : { matches: { totalCount: 0 } };
        if (matches.matches.totalCount) throw new Error(`${matches.matches.totalCount} probe matches are still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'buyers-waiting', order: 50, steps: buyersWaitingSteps };
