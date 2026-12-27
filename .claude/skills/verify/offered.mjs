// Steps for the offered log (#65, features/offered.md): اتعرضت عليه on اليوم logs the listing as a Proposal; a
// buyer is never matched again to a listing proposed to them, by the decision, by hand or from the Match page,
// whichever of their wishes fits it and whichever match job runs; another buyer still gets the listing; and the
// log shows on the buyer's العميل tab and the listing's الترشيحات tab. Probes: one buyer with two wishes for
// any type in وسط البلد at 1M to 2M, and listings on the sample flat (وسط البلد). Every probe name is unique per
// run and the last step soft-deletes them.
import { sampleId } from '../../../alameen/dev/sample-id.mjs';
import { OURS, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';
import { decisionRow, expectDecision, expectNoDecision, matchKey, openToday } from './today.mjs';

const SAMPLE = {
  areaCenter: 'a1a00000-0000-4000-8000-000001000001',
  flat: 'a1a00000-0000-4000-8000-000002000001',
  buyer: 'a1a00000-0000-4000-8000-000006000004',
  wish: 'a1a00000-0000-4000-8000-000007000001',
};
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const PLURAL = { Match: 'Matches', Proposal: 'Proposals', WishArea: 'WishAreas', Wish: 'Wishes', Listing: 'Listings', Person: 'People' };

export const offeredSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const buyer = { first: 'مشتري ترشيح', last: `تجربة ${run}` };
  const probe = {
    buyer: `${buyer.first} ${buyer.last}`,
    wish: `طلب ترشيح تجربة ${run}`,
    wish2: `طلب ترشيح تاني تجربة ${run}`,
    offered: `عرض اترشح تجربة ${run}`,
    control: `عرض ترشيح للمقارنة تجربة ${run}`,
    byHand: `عرض اترشح باليد تجربة ${run}`,
    before: `عرض اترشح قبل ما ينزل تجربة ${run}`,
    page: `عرض اتغير من صفحته تجربة ${run}`,
  };
  const LISTINGS = [probe.offered, probe.control, probe.byHand, probe.before, probe.page];
  const { graphql, runJob, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const ids = { buyer: null, wish: null, wish2: null, listings: {} };

  const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;
  const runMatch = async (job = 'match-recent') => {
    const summary = await runJob(job, {});
    if (!summary || summary.created === undefined) throw new Error(`${job} returned ${JSON.stringify(summary)}`);
    return summary;
  };
  // A listing whose readiness function has saved its checklist (that save bumps updatedAt; see leads.mjs).
  const createListing = async (name, { status = 'AVAILABLE', price = 1_900_000 } = {}) => {
    const { id } = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(name)}, propertyId: "${SAMPLE.flat}", dealType: SALE,
      status: ${status}, askingPrice: ${egp(price)} }) { id } }`)).createListing;
    for (const end = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 500))) {
      const node = (await gql(`{ listings(filter: { id: { eq: "${id}" } }) { edges { node { viviaReady viviaMissing } } } }`)).listings.edges[0].node;
      if (node.viviaReady || node.viviaMissing?.length) break;
      if (Date.now() > end) throw new Error(`readiness never saved listing ${name}`);
    }
    ids.listings[name] = id;
    return id;
  };
  const createWish = async (name, budgetMax) => {
    const { id } = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(name)}, buyerId: "${ids.buyer}", dealType: SALE, status: ACTIVE,
      budgetMin: ${egp(1_000_000)}, budgetMax: ${egp(budgetMax)}, paymentMode: EITHER }) { id } }`)).createWish;
    await gql(`mutation { createWishArea(data: { wishId: "${id}", areaId: "${SAMPLE.areaCenter}" }) { id } }`);
    return id;
  };
  // Matches of a listing, trashed ones included, for any buyer.
  const matchesOf = async (listingId) =>
    (await gql(`{ matches(filter: { listingId: { eq: "${listingId}" }, ${ANY_STATE} }) { edges { node { id status buyerId wishId deletedAt } } } }`))
      .matches.edges.map((e) => e.node);
  const probeMatchesOf = async (listingId) => (await matchesOf(listingId)).filter((m) => m.buyerId === ids.buyer);
  const proposalsOf = async (listingId) =>
    (await gql(`{ proposals(filter: { listingId: { eq: "${listingId}" }, buyerId: { eq: "${ids.buyer}" } }) { edges { node { id name outcome proposedAt } } } }`))
      .proposals.edges.map((e) => e.node);
  const one = (rows, what) => {
    if (rows.length !== 1) throw new Error(`expected one ${what}, found ${JSON.stringify(rows)}`);
    return rows[0];
  };
  // A record page loaded fresh from the server, on one of its tabs.
  const openRecordTab = async (page, object, id, tab, shows) => {
    await page.goto(`${FRONT}/object/${object}/${id}`);
    await openTab(page, tab, { shows: page.getByText(shows).filter({ visible: true }).first() });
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
    // Twenty refuses an empty "in" list, so a lookup by ids that found none finds nothing.
    const where = async (plural, field, values) => (values.length ? found(plural, `{ ${field}: { in: ${JSON.stringify(values)} }, ${ANY_STATE} }`) : []);
    const people = await found('people', `{ name: { firstName: { eq: ${JSON.stringify(buyer.first)} }, lastName: { eq: ${JSON.stringify(buyer.last)} } }, ${ANY_STATE} }`);
    const listings = await found('listings', `{ name: { in: ${JSON.stringify(LISTINGS)} }, ${ANY_STATE} }`);
    const wishes = await found('wishes', `{ name: { in: ${JSON.stringify([probe.wish, probe.wish2])} }, ${ANY_STATE} }`);
    // Wishes and listings first: a match job restores a trashed Match whose wish and offer are live.
    await remove('Wish', wishes);
    await remove('WishArea', await where('wishAreas', 'wishId', wishes));
    await remove('Listing', listings);
    // The probe buyer's wishes also match sample offers; leaving those Matches crowds القرارات past the 50 it shows.
    const matches = [...new Set([...(await where('matches', 'listingId', listings)), ...(await where('matches', 'buyerId', people))])];
    await remove('Match', matches);
    const proposals = [...new Set([...(await where('proposals', 'buyerId', people)), ...(await where('proposals', 'listingId', listings))])];
    await remove('Proposal', proposals);
    await remove('Person', people);
    await removeEventsAbout([...people, ...listings, ...wishes, ...matches, ...proposals]);
  };

  const steps = [
    {
      // اتعرضت عليه on a new match: the Match is OFFERED and the listing is in the offered log, waiting, once.
      name: 'offered-approve-logs',
      async run({ page }) {
        ids.buyer = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(buyer.first)}, lastName: ${JSON.stringify(buyer.last)} },
          buyerStage: QUALIFIED }) { id } }`)).createPerson.id;
        ids.wish = await createWish(probe.wish, 2_000_000);
        const listing = await createListing(probe.offered);
        await runMatch();
        const match = one(await probeMatchesOf(listing), 'probe match of the offered listing');
        await openToday(page);
        await expectDecision(page, matchKey(match.id), 'the probe match in القرارات on اليوم');
        await decisionRow(page, matchKey(match.id)).getByRole('button', { name: 'Shown to client', exact: true }).click();
        await decisionRow(page, matchKey(match.id)).waitFor({ state: 'detached', timeout: 15000 });
        const status = one(await probeMatchesOf(listing), 'match after اتعرضت عليه').status;
        if (status !== 'OFFERED') throw new Error(`the match is ${status} after اتعرضت عليه, expected OFFERED`);
        const logged = one(await proposalsOf(listing), 'proposal after اتعرضت عليه');
        if (logged.outcome !== 'WAITING' || Math.abs(Date.now() - Date.parse(logged.proposedAt)) > 10 * 60_000 || !logged.name?.includes(probe.offered)) {
          throw new Error(`اتعرضت عليه logged ${JSON.stringify(logged)}, expected a WAITING proposal named for the listing, dated now`);
        }
        // A rerun of the match job logs no second one for the OFFERED match.
        await runMatch();
        one(await proposalsOf(listing), 'proposal after a rerun');
        await openToday(page);
        await expectNoDecision(page, matchKey(match.id), 'an offered match', queueKeys);
        await shot(page, 'offered-approve-logs');
      },
    },
    {
      // The buyer's second wish fits the offered listing too: no new Match, from either job. The control listing,
      // made in the same run, fits both wishes and gets exactly one Match for the buyer, so the empty answer is
      // the rule and not a job that did not run.
      name: 'offered-never-twice',
      async run() {
        ids.wish2 = await createWish(probe.wish2, 2_500_000);
        const control = await createListing(probe.control);
        await runMatch();
        await runMatch('match-nightly');
        const offered = await probeMatchesOf(ids.listings[probe.offered]);
        if (offered.length !== 1 || offered.some((m) => m.wishId === ids.wish2)) throw new Error(`the offered listing was matched to the buyer again: ${JSON.stringify(offered)}`);
        one(await probeMatchesOf(control), "probe match of the control listing (two of the buyer's wishes fit it)");
      },
    },
    {
      // A Proposal logged by hand (saved empty first, the way New does, then given its buyer and listing): the
      // listing's NEW match turns OFFERED so اليوم stops asking, and the proposal gets its name. A listing
      // proposed before it went on the market is never matched to the buyer, while the sample buyer, never
      // offered it, still gets it.
      name: 'offered-by-hand',
      async run({ page }) {
        const byHand = await createListing(probe.byHand);
        await runMatch();
        const match = one(await probeMatchesOf(byHand), 'probe match of the listing proposed by hand');
        const { id } = (await gql('mutation { createProposal(data: {}) { id } }')).createProposal;
        await gql(`mutation { updateProposal(id: "${id}", data: { buyerId: "${ids.buyer}", listingId: "${byHand}", outcome: INTERESTED }) { id } }`);
        const before = await createListing(probe.before, { status: 'RESERVED' });
        await gql(`mutation { createProposal(data: { buyerId: "${ids.buyer}", listingId: "${before}" }) { id } }`);
        await gql(`mutation { updateListing(id: "${before}", data: { status: AVAILABLE }) { id } }`);
        await runMatch();
        const status = one(await probeMatchesOf(byHand), 'match of the listing proposed by hand').status;
        if (status !== 'OFFERED') throw new Error(`the NEW match of a listing proposed by hand is ${status}, expected OFFERED`);
        const named = one(await proposalsOf(byHand), 'hand-logged proposal');
        if (named.name !== `${probe.buyer} ← ${probe.byHand}`) throw new Error(`the hand-logged proposal is named ${JSON.stringify(named.name)}`);
        if ((await probeMatchesOf(before)).length) throw new Error('a listing proposed before it was on the market was matched to the buyer');
        if (!(await matchesOf(before)).some((m) => m.buyerId === SAMPLE.buyer)) throw new Error('the sample buyer, never offered it, got no match for the listing');
        await openToday(page);
        await expectNoDecision(page, matchKey(match.id), 'a match whose listing was proposed by hand', queueKeys);
      },
    },
    {
      name: 'offered-from-match-page',
      async run({ page }) {
        const listing = await createListing(probe.page);
        await runMatch();
        const match = one(await probeMatchesOf(listing), 'probe match of the page listing');
        await gql(`mutation { updateMatch(id: "${match.id}", data: { status: INTERESTED }) { id } }`);
        await runMatch();
        const logged = one(await proposalsOf(listing), 'proposal of a match moved to مهتم');
        if (logged.outcome !== 'INTERESTED') throw new Error(`a match moved to مهتم logged ${logged.outcome}`);
        await openRecordTab(page, 'listing', listing, 'Proposals', probe.buyer);
        await expectText(page, probe.buyer, "the buyer on the listing's الترشيحات tab");
        await expectText(page, 'Interested', "the Interested answer on the listing's Proposals tab");
        await shot(page, 'offered-listing-tab');
        await openRecordTab(page, 'person', ids.buyer, 'Client', 'Proposed to');
        await expectText(page, 'Proposed to', "the Proposed to table on the buyer's Client tab");
        for (const name of [probe.offered, probe.byHand, probe.page]) {
          const proposal = one(await proposalsOf(ids.listings[name]), name);
          await expectText(page.getByTestId(`row-id-${proposal.id}`), name, `${name} in the buyer's proposal table`);
        }
        const context = page.getByTestId('buyer-context');
        await context.getByText(probe.wish, { exact: true }).waitFor({ state: 'visible' });
        await context.getByText(probe.wish2, { exact: true }).waitFor({ state: 'visible' });
        const comparison = (name) => context.getByTestId('buyer-comparison').filter({ hasText: name });
        for (const [name, state] of [[probe.control, 'Suggested'], [probe.offered, 'Offered, awaiting reply'], [probe.page, 'Interested']]) {
          await comparison(name).getByText(state, { exact: true }).waitFor({ state: 'visible' });
        }
        const history = context.getByTestId('buyer-offers');
        await history.getByText(probe.before, { exact: true }).waitFor({ state: 'visible' });
        if (await history.getByText(probe.control, { exact: true }).count()) throw new Error('a suggestion appeared as a recorded offer');
        await shot(page, 'offered-person-tab');
        const control = comparison(probe.control);
        const press = (where, name) => where.getByRole('button', { name, exact: true }).click();
        await press(control, 'Record offer');
        await press(control, 'Cancel');
        if ((await proposalsOf(ids.listings[probe.control])).length) throw new Error('cancel recorded a proposal');
        await press(control, 'Record offer');
        await press(control, 'Yes, record offer');
        await control.getByText('Offered, awaiting reply', { exact: true }).waitFor({ state: 'visible' });
        const saved = one(await proposalsOf(ids.listings[probe.control]), 'buyer panel offer');
        if (saved.outcome !== 'WAITING') throw new Error('a new offer invented an answer');
        const repeat = comparison(probe.page);
        await press(repeat, 'Record another offer');
        await repeat.getByText('Interested', { exact: true }).waitFor({ state: 'visible' });
        await press(repeat, 'Yes, record offer');
        await repeat.getByText('Offered, awaiting reply', { exact: true }).waitFor({ state: 'visible' });
        const repeated = await proposalsOf(listing);
        if (repeated.length !== 2 || !repeated.some((p) => p.id === logged.id && p.outcome === 'INTERESTED')
          || !repeated.some((p) => p.id !== logged.id && p.outcome === 'WAITING')) throw new Error('repeat lost the original response');
        await press(context, 'Show this customer in today’s schedule');
        const today = context.getByTestId('buyer-today');
        await expectText(today, 'No follow-up due', 'why this buyer has no due call');
        await press(today, 'Back to customer');
        await today.waitFor({ state: 'detached' });
        await expectText(context, probe.wish, 'original request after returning');
        await openRecordTab(page, 'person', ids.buyer, 'Client', 'Proposed to');
        await history.getByText(probe.page, { exact: true }).nth(1).waitFor({ state: 'visible' });
        await shot(page, 'offered-repeat-history');
        await openToday(page);
      },
    },
    {
      name: 'cleanup-offered',
      async run() {
        await removeProbes();
        const left = await gql(`{ proposals(filter: { buyerId: { eq: "${ids.buyer}" } }) { totalCount } }`);
        if (left.proposals.totalCount) throw new Error('probe proposals are still live after cleanup');
        // The sample's own proposals are untouched.
        const salma = sampleId('buyer-history', 'landBuyer');
        const { proposals } = await gql(`{ proposals(filter: { buyerId: { in: ["${SAMPLE.buyer}", "${salma}"] } }) {
          totalCount edges { node { id buyerId } }
        } }`);
        const buyers = new Map(proposals.edges.map(({ node }) => [node.id, node.buyerId]));
        if (proposals.totalCount !== 2 || buyers.get('a1a00000-0000-4000-8000-000016000001') !== salma
          || buyers.get('a1a00000-0000-4000-8000-000016000002') !== SAMPLE.buyer) {
          throw new Error('expected the land proposal for Salma and the house proposal for Hala');
        }
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'offered', order: 40, steps: offeredSteps };
