// Steps for leads (features/leads.md): the buyers' and sellers' boards by stage, a stage moved on the Person
// page, a Wish with an area, the match jobs (a match, no match, a sighting match, one match per pair ever, a
// trashed match kept as dismissed, the five-minute window's edge, the nightly run, a buyer back from ضاع, a
// property moved into the wish's area), and the match and follow-up decisions of القرارات on اليوم. Probes use the sample's flat (an apartment of 120 m²
// in وسط البلد) and land (شارع الجيش); every probe name is unique per run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';
import { expectDecision, expectNoDecision, expectNoDecisionText, followUpKey, matchKey, openToday } from './today.mjs';
import { newRecord } from './new-record.mjs';

const BUYER_STAGES = ['اتواصل', 'مؤهل', 'مكالمة محجوزة', 'اتكلمنا', 'وافق على العمولة', 'معاينة', 'صفقة', 'ضاع'];
const SAMPLE = {
  areaCenter: 'a1a00000-0000-4000-8000-000001000001',
  areaArmy: 'a1a00000-0000-4000-8000-000001000002',
  wish: 'a1a00000-0000-4000-8000-000007000001',
  flat: 'a1a00000-0000-4000-8000-000002000001',
  buyer: 'a1a00000-0000-4000-8000-000006000004',
  land: 'a1a00000-0000-4000-8000-000002000003',
};
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const DAY = 86_400_000;
// Twenty's plural mutation names.
const PLURAL = { Match: 'Matches', WishArea: 'WishAreas', Wish: 'Wishes', Listing: 'Listings', Sighting: 'Sightings', Property: 'Properties', Person: 'People' };
// match-recent's window (RECENT_MINUTES in match-recent.logic-function.ts).
const RECENT_MS = 15 * 60_000;

export const leadsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const buyer = { first: 'مشتري', last: `تجربة ${run}` };
  const seller = { first: 'بايع', last: `تجربة ${run}` };
  const probe = {
    buyer: `${buyer.first} ${buyer.last}`,
    seller: `${seller.first} ${seller.last}`,
    wish: `طلب تجربة ${run}`,
    // SALE listings on the flat unless said otherwise. The wish: any type, وسط البلد, 1M to 2M.
    listing: `عرض مطابق تجربة ${run}`,
    control: `عرض مطابق تاني تجربة ${run}`,
    rent: `عرض إيجار تجربة ${run}`,
    otherArea: `عرض شارع الجيش تجربة ${run}`,
    perM2: `بوست للمتر تجربة ${run}`,
    overBudget: `بوست فوق الميزانية تجربة ${run}`,
    perQirat: `بوست بالقيراط تجربة ${run}`,
    dollars: `بوست بالدولار تجربة ${run}`,
    oldPost: `بوست قديم تجربة ${run}`,
    edge: `عرض طرف الشباك تجربة ${run}`,
    lostBuyer: `عرض للمشتري الراجع تجربة ${run}`,
    moved: `عرض عقار اتنقل تجربة ${run}`,
    property: `عقار اتنقل تجربة ${run}`,
  };
  const { graphql, untilSaved, runJob, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const ids = { buyer: null, seller: null, wish: null };

  const egp = (amount, currency = 'EGP') => `{ amountMicros: ${amount * 1e6}, currencyCode: "${currency}" }`;
  const createSighting = async (name, { price, unit, currency = 'EGP', seenAt = new Date().toISOString() }) =>
    (await gql(`mutation { createSighting(data: { name: ${JSON.stringify(name)}, propertyId: "${SAMPLE.flat}", source: FACEBOOK_GROUP,
      dealType: SALE, priceUnit: ${unit}, price: ${egp(price, currency)}, seenAt: "${seenAt}" }) { id } }`)).createSighting.id;
  // When the server last saved a record, in epoch ms.
  const updatedAt = async (plural, id) =>
    Date.parse((await gql(`{ ${plural}(filter: { id: { eq: "${id}" } }) { edges { node { updatedAt } } } }`))[plural].edges[0].node.updatedAt);
  // When the server last saved a listing, once the readiness function has saved its checklist. A new listing
  // reads viviaReady false and viviaMissing [] (Twenty returns an empty multi-select as []), and readiness
  // always writes ready, or at least one missing item, so either one means it has saved.
  const readinessSaved = async (id, timeoutMs = 30_000) => {
    for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
      const node = (await gql(`{ listings(filter: { id: { eq: "${id}" } }) { edges { node { updatedAt viviaReady viviaMissing } } } }`)).listings.edges[0].node;
      if (node.viviaReady || node.viviaMissing?.length) return Date.parse(node.updatedAt);
    }
    throw new Error(`readiness never saved listing ${id}'s checklist within ${timeoutMs} ms`);
  };
  // A listing made here, returned once readiness has saved it: that save bumps updatedAt, and a step that
  // reads updatedAt to tell what changed must not see it land later.
  const createListing = async (name, { property = SAMPLE.flat, dealType = 'SALE', price }) => {
    const { id } = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(name)}, propertyId: "${property}", dealType: ${dealType},
      status: AVAILABLE, askingPrice: ${egp(price)} }) { id } }`)).createListing;
    await readinessSaved(id);
    return id;
  };
  // The sample wish's live Matches, which the handoff shows: the steps must leave them as they found them.
  const sampleMatches = async () =>
    (await gql(`{ matches(filter: { wishId: { eq: "${SAMPLE.wish}" } }) { edges { node { id } } } }`)).matches.edges.map((e) => e.node.id).sort().join(',');
  let sampleBefore = null;
  // The probe wish's matches, trashed ones included, with the offer each one points at.
  const wishMatches = async () =>
    (await gql(`{ matches(filter: { wishId: { eq: "${ids.wish}" }, ${ANY_STATE} }) { edges { node {
      id name fit status listingId sightingId deletedAt } } } }`)).matches.edges.map((e) => e.node);
  const matchesOf = async (offerId) => (await wishMatches()).filter((m) => m.listingId === offerId || m.sightingId === offerId);
  const personId = async (first, last) =>
    (await gql(`{ people(filter: { name: { firstName: { eq: ${JSON.stringify(first)} }, lastName: { eq: ${JSON.stringify(last)} } } }) {
      edges { node { id buyerStage sellerStage } } } }`)).people.edges.map((e) => e.node)[0];

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const expectNoText = async (page, texts, where) => {
    for (const text of texts) {
      if (await page.getByText(text, { exact: true }).filter({ visible: true }).count()) throw new Error(`${where} shows "${text}"`);
    }
  };
  // Opens a People view through the view picker, the way a user switches boards, and reloads it.
  const openPeopleView = async (page, name) => {
    await page.getByText('الناس', { exact: true }).first().click();
    await page.waitForURL(/\/objects\/people/);
    await page.locator('[data-testid="top-bar-title"]').waitFor();
    await page.getByText(/^(All الناس|المشترين|البايعين)/).filter({ visible: true }).first().click();
    await page.getByText(name, { exact: true }).filter({ visible: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload(); // the board is read from the server, not the client cache
    await page.locator('[data-rfd-droppable-id]').first().waitFor();
  };
  // The kanban column a card sits in: the stage header whose left edge is nearest the card's.
  const columnOf = async (page, name, headers) => {
    const card = page.locator('[data-rfd-draggable-id]', { hasText: name }).first();
    try { await card.waitFor({ timeout: 15000 }); } catch { return null; }
    const box = await card.boundingBox();
    let best = null;
    for (const header of headers) {
      const h = await page.getByText(header, { exact: true }).filter({ visible: true }).first().boundingBox().catch(() => null);
      if (h && h.x <= box.x + box.width && (!best || Math.abs(h.x - box.x) < best.d)) best = { header, d: Math.abs(h.x - box.x) };
    }
    return best?.header ?? null;
  };
  const expectColumn = async (page, name, column, headers) => {
    const got = await columnOf(page, name, headers);
    if (got !== column) throw new Error(`${name} is in column ${got ?? '(no card)'} after a reload, expected ${column}`);
  };
  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const recordField = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).first();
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
  // match-recent now, or with its clock at `now` (epoch ms): its window is then the 15 minutes before `now`.
  const runMatch = async (now) => {
    const summary = await runJob('match-recent', now === undefined ? {} : { now: new Date(now).toISOString() });
    if (!summary || summary.created === undefined) throw new Error(`match-recent returned ${JSON.stringify(summary)}`);
    return summary;
  };

  // Soft-deletes the probes through the API (Twenty's own delete); safe to run twice or with nothing created.
  const removeProbes = async () => {
    // One delete for everything a filter finds, so cleanup stays inside the dev key's 100 requests a minute.
    const remove = async (plural, singular, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: ${filter}) { edges { node { id } } } }`);
      const targets = found.edges.map((e) => e.node.id);
      if (targets.length) await gql(`mutation { delete${PLURAL[singular]}(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
    };
    const offers = [probe.listing, probe.control, probe.rent, probe.otherArea, probe.edge, probe.lostBuyer, probe.moved];
    const posts = [probe.perM2, probe.overBudget, probe.perQirat, probe.dollars, probe.oldPost];
    const wishes = (await gql(`{ wishes(filter: { name: { eq: ${JSON.stringify(probe.wish)} }, ${ANY_STATE} }) { edges { node { id } } } }`)).wishes.edges.map((e) => e.node.id);
    const offerIds = async (plural) =>
      (await gql(`{ ${plural}(filter: { name: { in: ${JSON.stringify(plural === 'listings' ? offers : posts)} }, ${ANY_STATE} }) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
    const [listingIds, sightingIds] = [await offerIds('listings'), await offerIds('sightings')];
    const peopleIds = (await gql(`{ people(filter: { or: [${[buyer, seller].map((p) => `{ name: { firstName: { eq: ${JSON.stringify(p.first)} }, lastName: { eq: ${JSON.stringify(p.last)} } } }`).join(', ')}], ${ANY_STATE} }) { edges { node { id } } } }`)).people.edges.map((e) => e.node.id);
    const propertyIds = (await gql(`{ properties(filter: { name: { eq: ${JSON.stringify(probe.property)} }, ${ANY_STATE} }) { edges { node { id } } } }`)).properties.edges.map((e) => e.node.id);
    // Wish and offers first: a match job restores a trashed Match whose wish and offer are live (as dismissed),
    // so its Matches go to the trash only once they are.
    await remove('wishes', 'Wish', `{ name: { eq: ${JSON.stringify(probe.wish)} } }`);
    await remove('listings', 'Listing', `{ name: { in: ${JSON.stringify(offers)} } }`);
    await remove('sightings', 'Sighting', `{ name: { in: ${JSON.stringify(posts)} } }`);
    await remove('properties', 'Property', `{ name: { eq: ${JSON.stringify(probe.property)} } }`);
    for (const wishId of wishes) {
      await remove('matches', 'Match', `{ wishId: { eq: "${wishId}" } }`);
      await remove('wishAreas', 'WishArea', `{ wishId: { eq: "${wishId}" } }`);
    }
    // The sample buyer's wish matches some probe offers too. Twenty rejects an empty "in" list, so a side
    // with no probe offers is left out of the filter.
    const bySide = [['listingId', listingIds], ['sightingId', sightingIds]].filter(([, list]) => list.length);
    if (bySide.length) await remove('matches', 'Match', `{ or: [${bySide.map(([field, list]) => `{ ${field}: { in: ${JSON.stringify(list)} } }`).join(', ')}] }`);
    for (const p of [buyer, seller]) {
      await remove('people', 'Person', `{ name: { firstName: { eq: ${JSON.stringify(p.first)} }, lastName: { eq: ${JSON.stringify(p.last)} } } }`);
    }
    // The probes' events, trashed Matches' included: a Match of a probe sighting names only the sample buyer.
    const anySide = [['wishId', wishes], ...bySide].filter(([, list]) => list.length);
    const matchIds = anySide.length
      ? (await gql(`{ matches(filter: { or: [${anySide.map(([field, list]) => `{ ${field}: { in: ${JSON.stringify(list)} } }`).join(', ')}], ${ANY_STATE} }, first: 200) { edges { node { id } } } }`)).matches.edges.map((e) => e.node.id)
      : [];
    await removeEventsAbout([...peopleIds, ...propertyIds, ...wishes, ...listingIds, ...sightingIds, ...matchIds]);
  };

  const steps = [
    {
      // A buyer made on the board, in its first column, is a buyer at that stage.
      name: 'leads-buyers-board',
      async run({ page }) {
        sampleBefore = await sampleMatches();
        await openPeopleView(page, 'المشترين');
        // The board shows only buyers through its hidden no-stage column, not a filter chip that Twenty would
        // draw in English ("مرحلة المشتري: NotEmpty").
        if (await page.getByText(/NotEmpty/).filter({ visible: true }).count()) throw new Error("the buyers' board shows a NotEmpty filter chip");
        const xs = [];
        for (const stage of BUYER_STAGES.slice(0, 4)) xs.push((await page.getByText(stage, { exact: true }).filter({ visible: true }).first().boundingBox())?.x);
        if (xs.some((x) => x === undefined) || xs.some((x, i) => i && x <= xs[i - 1])) {
          throw new Error(`the buyers' board columns are not ${BUYER_STAGES.slice(0, 4).join(', ')} in order (x: ${xs.join(', ')})`);
        }
        const first = await page.getByText(BUYER_STAGES[0], { exact: true }).filter({ visible: true }).first().boundingBox();
        const news = page.getByText('New', { exact: true }).filter({ visible: true });
        let add = null;
        for (let i = 0; i < (await news.count()) && !add; i++) {
          const b = await news.nth(i).boundingBox();
          if (b && Math.abs(b.x - first.x) < 150 && b.y > first.y) add = news.nth(i);
        }
        if (!add) throw new Error(`no New button under ${BUYER_STAGES[0]}`);
        // Wait for Twenty's create before typing, as in create-person: an early name can be lost.
        const created = page.waitForResponse((r) => r.url().endsWith('/graphql') && (r.request().postData() ?? '').includes('createPerson'));
        await add.click();
        await created;
        const firstName = page.getByPlaceholder(/F[\u200b-\u200d]*i[\u200b-\u200d]*rst name/);
        await firstName.waitFor();
        await firstName.fill(buyer.first);
        await page.keyboard.press('Tab'); // the name is one composite field: Tab moves first name to last name
        await page.keyboard.type(buyer.last);
        await page.keyboard.press('Enter');
        await expectText(page, probe.buyer, 'the new buyer in its side panel');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        ({ id: ids.buyer } = await untilSaved('people', `{ name: { firstName: { eq: ${JSON.stringify(buyer.first)} }, lastName: { eq: ${JSON.stringify(buyer.last)} } } }`,
          'id buyerStage', { buyerStage: 'STARTED' }));
        await page.reload();
        await expectColumn(page, probe.buyer, BUYER_STAGES[0], BUYER_STAGES);
        await shot(page, 'leads-buyers-board');
      },
    },
    {
      // The stage moved on the Person page's العميل tab moves the card.
      name: 'leads-stage-move',
      async run({ page }) {
        await page.goto(`${FRONT}/object/person/${ids.buyer}`);
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        await chooseOnRecord(page, 'buyerStage', 'مؤهل');
        await untilSaved('people', ids.buyer, 'buyerStage', { buyerStage: 'QUALIFIED' });
        await page.reload();
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        const shown = await recordField(page, 'buyerStage').innerText();
        if (!shown.includes('مؤهل')) throw new Error(`the buyer's page shows stage "${shown}" after a reload, expected مؤهل`);
        await openPeopleView(page, 'المشترين');
        await expectColumn(page, probe.buyer, 'مؤهل', BUYER_STAGES);
        if ((await personId(buyer.first, buyer.last)).buyerStage !== 'QUALIFIED') throw new Error('the server does not hold QUALIFIED');
        await shot(page, 'leads-stage-move');
      },
    },
    {
      // A seller shows on the sellers' board in its stage, and not on the buyers' board; the buyer is not a seller.
      name: 'leads-sellers-board',
      async run({ page }) {
        ids.seller = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(seller.first)}, lastName: ${JSON.stringify(seller.last)} },
          sellerStage: CALL, leadSource: SIGN }) { id } }`)).createPerson.id;
        await openPeopleView(page, 'البايعين');
        await expectColumn(page, probe.seller, 'اتكلمنا', ['اتواصل', 'مؤهل', 'اتكلمنا', 'التصوير محجوز', 'اتعرض', 'ضاع']);
        await expectNoText(page, [probe.buyer], "the sellers' board");
        await shot(page, 'leads-sellers-board');
        await openPeopleView(page, 'المشترين');
        await expectColumn(page, probe.buyer, 'مؤهل', BUYER_STAGES);
        await expectNoText(page, [probe.seller], "the buyers' board");
      },
    },
    {
      // A Wish made from the الطلبات menu, for the buyer, with an area added; the match job names the area row,
      // so the Wish page lists the area by name.
      name: 'wish-with-areas',
      async run({ page }) {
        await page.getByText('الطلبات', { exact: true }).first().click();
        await page.waitForURL(/\/objects\/wishes/);
        await newRecord(page, () => page.getByRole('button', { name: 'Create new طلب' }).click());
        await page.getByPlaceholder('الطلب').waitFor();
        await page.keyboard.type(probe.wish);
        await page.keyboard.press('Enter');
        await expectText(page, probe.wish, 'the new wish in its side panel');
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-buyer-"]').first().click();
        await page.keyboard.type(probe.buyer);
        await page.getByRole('listbox').getByText(probe.buyer, { exact: true }).click();
        await page.getByRole('button', { name: /^Open/ }).click();
        await page.waitForURL(/\/object\/wish\/[0-9a-f-]{36}/);
        ids.wish = page.url().match(/\/object\/wish\/([0-9a-f-]{36})/)[1];
        await untilSaved('wishes', ids.wish, 'name buyerId', { name: probe.wish, buyerId: ids.buyer });
        await gql(`mutation { updateWish(id: "${ids.wish}", data: { budgetMin: ${egp(1_000_000)}, budgetMax: ${egp(2_000_000)} }) { id } }`);
        await gql(`mutation { createWishArea(data: { wishId: "${ids.wish}", areaId: "${SAMPLE.areaCenter}" }) { id } }`);
        const summary = await runMatch();
        if (!summary.areasNamed) throw new Error(`match-recent named no area row: ${JSON.stringify(summary)}`);
        await page.reload();
        await expectText(page, probe.buyer, 'the buyer on the wish page after a reload');
        await expectText(page, 'وسط البلد - دسوق (عينة)', 'the area, by name, on the wish page after a reload');
        await shot(page, 'wish-with-areas');
      },
    },
    {
      // A matching listing pops up on اليوم; later price edits add nothing. A match put in the trash (Twenty's
      // delete) is dismissed: the next run takes it out of the trash as اتشالت, so Twenty's purge cannot
      // destroy it and the pair is never matched again; it does not show on اليوم.
      name: 'wish-auto-match',
      async run({ page }) {
        const listing = await createListing(probe.listing, { price: 1_900_000 });
        await runMatch();
        let found = await matchesOf(listing);
        if (found.length !== 1 || found[0].fit !== 'EXACT' || found[0].sightingId) throw new Error(`expected one EXACT listing match, found ${JSON.stringify(found)}`);
        await openToday(page);
        await expectDecision(page, matchKey(found[0].id), 'the new match in القرارات on اليوم');
        await shot(page, 'wish-auto-match');
        await gql(`mutation { updateListing(id: "${listing}", data: { askingPrice: ${egp(2_150_000)} }) { id } }`);
        await runMatch();
        found = await matchesOf(listing);
        if (found.length !== 1 || found[0].fit !== 'EXACT') throw new Error(`a price edit changed the matches: ${JSON.stringify(found)}`);
        await gql(`mutation { deleteMatch(id: "${found[0].id}") { id } }`);
        await gql(`mutation { updateListing(id: "${listing}", data: { askingPrice: ${egp(1_950_000)} }) { id } }`);
        await runMatch();
        found = await matchesOf(listing);
        if (found.length !== 1 || found[0].deletedAt || found[0].status !== 'DISMISSED') {
          throw new Error(`a trashed match is not kept as a dismissed one out of the trash: ${JSON.stringify(found)}`);
        }
        await openToday(page);
        await expectNoDecision(page, matchKey(found[0].id), 'a dismissed match', queueKeys);
      },
    },
    {
      // A rent listing and a listing in another area match nothing; the control listing made in the same run
      // does, so the empty answer is the rule and not a job that did not run.
      name: 'wish-no-match',
      async run() {
        const control = await createListing(probe.control, { price: 1_500_000 });
        const rent = await createListing(probe.rent, { dealType: 'RENT', price: 1_500_000 });
        const otherArea = await createListing(probe.otherArea, { property: SAMPLE.land, price: 1_500_000 });
        await runMatch();
        const [c, r, o] = [await matchesOf(control), await matchesOf(rent), await matchesOf(otherArea)];
        if (c.length !== 1) throw new Error(`the control listing has ${c.length} matches, expected 1`);
        if (r.length || o.length) throw new Error(`matched a rent listing (${r.length}) or a listing in another area (${o.length})`);
      },
    },
    {
      // A post priced per m² on the flat (15,000 × 120 m² = 1.8M) matches with the sighting set and no listing;
      // a post at 2.15M, within 10% over the budget, matches as فوق الميزانية; one at 2,625,000 a qirat
      // (175 m²) is 1.8M for the 120 m² flat, في الميزانية; one in dollars matches as بعملة تانية.
      name: 'sighting-match',
      async run() {
        const perM2 = await createSighting(probe.perM2, { price: 15_000, unit: 'PER_M2' });
        const over = await createSighting(probe.overBudget, { price: 2_150_000, unit: 'TOTAL' });
        const perQirat = await createSighting(probe.perQirat, { price: 2_625_000, unit: 'PER_QIRAT' });
        const dollars = await createSighting(probe.dollars, { price: 40_000, unit: 'TOTAL', currency: 'USD' });
        await runMatch();
        const [a, b, c, d] = [await matchesOf(perM2), await matchesOf(over), await matchesOf(perQirat), await matchesOf(dollars)];
        if (a.length !== 1 || a[0].sightingId !== perM2 || a[0].listingId !== null || a[0].fit !== 'EXACT') throw new Error(`per-m² post: ${JSON.stringify(a)}`);
        if (b.length !== 1 || b[0].fit !== 'OVER_BUDGET') throw new Error(`over-budget post: ${JSON.stringify(b)}`);
        if (c.length !== 1 || c[0].fit !== 'EXACT') throw new Error(`per-qirat post: ${JSON.stringify(c)}`);
        if (d.length !== 1 || d[0].fit !== 'OTHER_CURRENCY') throw new Error(`dollar post: ${JSON.stringify(d)}`);
      },
    },
    {
      // match-recent's window is the 15 minutes up to its clock, edge included: run with its clock set so a new
      // listing is exactly 15 minutes old it sees the listing and matches it; a millisecond later it sees no
      // change at all. The window is read from the run's own summary, so a cron run in between changes nothing.
      name: 'match-lookback-edge',
      async run() {
        const edge = await createListing(probe.edge, { price: 1_700_000 });
        // The readiness function (B9) saves the new listing's checklist a moment after create, and other functions
        // may write it again later, each moving updatedAt. A run that saw a change is only wrong if updatedAt stayed
        // where the window was set; when it moved under the run, set the window again from the new value.
        const updatedAt = async () => Date.parse((await gql(`{ listings(filter: { id: { eq: "${edge}" } }) { edges { node { updatedAt } } } }`)).listings.edges[0].node.updatedAt);
        let at = await readinessSaved(edge);
        for (let attempt = 1; ; attempt++) {
          const outside = await runMatch(at + RECENT_MS + 1);
          if (outside.read.changedOffers === 0 && outside.read.changedWishes === 0) break;
          const now = await updatedAt();
          if (now === at || attempt === 3) {
            throw new Error(`a run whose window ends a millisecond after the listing saw changes: ${JSON.stringify(outside.read)} (updatedAt ${new Date(now).toISOString()}, window set from ${new Date(at).toISOString()})`);
          }
          console.log(`     the listing was written again after its readiness save (${new Date(at).toISOString()} → ${new Date(now).toISOString()}); window set again`);
          at = now;
        }
        const inside = await runMatch(at + RECENT_MS);
        if (inside.read.changedOffers !== 1) throw new Error(`a run whose window starts at the listing saw ${inside.read.changedOffers} changed offers, expected 1`);
        if ((await matchesOf(edge)).length !== 1) throw new Error('the listing at the window edge has no match');
      },
    },
    {
      // A post seen 40 days ago is past the 30 days a sighting stays live: no run matches it today. The nightly
      // run, every wish against every live offer, matches it once its clock is set to the day after the post.
      name: 'match-nightly',
      async run() {
        const seenAt = Date.now() - 40 * DAY;
        const old = await createSighting(probe.oldPost, { price: 1_800_000, unit: 'TOTAL', seenAt: new Date(seenAt).toISOString() });
        await runJob('match-nightly');
        if ((await matchesOf(old)).length) throw new Error('a post seen 40 days ago matched');
        // The clock set back also makes every other old post live, so the run matches the sample's old posts too
        // (#37). Those matches the real clock never makes are trashed with their events, or their decisions fill
        // القرارات past its top 50 for the steps after this one.
        const startedAt = new Date().toISOString();
        const summary = await runJob('match-nightly', { now: new Date(seenAt + DAY).toISOString() });
        if (summary.created < 1 || summary.deferred !== 0) throw new Error(`the nightly run created ${summary.created} and deferred ${summary.deferred}`);
        const own = new Set((await matchesOf(old)).map((m) => m.id));
        const made = await gql(`{ matches(filter: { createdAt: { gte: "${startedAt}" } }, first: 200) { edges { node { id } } } }`);
        const strays = made.matches.edges.map((e) => e.node.id).filter((id) => !own.has(id));
        if (strays.length) {
          await gql(`mutation { deleteMatches(filter: { id: { in: ${JSON.stringify(strays)} } }) { id } }`);
          await removeEventsAbout(strays);
        }
        const found = await matchesOf(old);
        if (found.length !== 1 || found[0].fit !== 'EXACT') throw new Error(`the nightly run's match for the old post: ${JSON.stringify(found)}`);
      },
    },
    {
      // Due follow-ups are decisions on اليوم for buyers and sellers alike; a lost buyer leaves the queue. Rows are
      // found by the person's id: their names also show in the match lines.
      name: 'queue-follow-ups',
      async run({ page }) {
        const yesterday = new Date(Date.now() - 86400000).toISOString();
        for (const id of [ids.buyer, ids.seller]) await gql(`mutation { updatePerson(id: "${id}", data: { followUpAt: "${yesterday}" }) { id } }`);
        await openToday(page);
        await expectDecision(page, followUpKey(ids.buyer), 'the buyer\'s follow-up in القرارات');
        await expectDecision(page, followUpKey(ids.seller), 'the seller\'s follow-up (no buyer stage) in القرارات');
        await shot(page, 'queue-follow-ups');
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: LOST }) { id } }`);
        await openToday(page);
        await expectDecision(page, followUpKey(ids.seller), 'the seller\'s follow-up still in القرارات');
        await expectNoDecision(page, followUpKey(ids.buyer), 'a lost buyer', queueKeys);
      },
    },
    {
      // A buyer at ضاع gets no match. Back at مؤهل, the five-minute run sees the buyer change and matches the
      // listing made while they were lost, even with the listing outside its window.
      name: 'match-lost-buyer',
      async run() {
        const offer = await createListing(probe.lostBuyer, { price: 1_600_000 });
        await runMatch();
        if ((await matchesOf(offer)).length) throw new Error('a buyer at ضاع got a match');
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: QUALIFIED }) { id } }`);
        const back = await updatedAt('people', ids.buyer);
        if ((await updatedAt('listings', offer)) >= back) throw new Error('the listing was saved after the buyer came back');
        const summary = await runMatch(back + RECENT_MS);
        if (summary.read.changedOffers !== 0 || summary.read.changedPeople < 1) {
          throw new Error(`expected a run that sees the buyer and not the listing: ${JSON.stringify(summary.read)}`);
        }
        if ((await matchesOf(offer)).length !== 1) throw new Error('a buyer back from ضاع did not get the listing');
      },
    },
    {
      // A listing on a property in شارع الجيش does not match the وسط البلد wish. Once the property moves to وسط
      // البلد, the five-minute run sees the property change and matches the listing, which itself did not change.
      name: 'match-property-moved',
      async run() {
        const property = (await gql(`mutation { createProperty(data: { name: ${JSON.stringify(probe.property)}, propertyType: APARTMENT,
          areaId: "${SAMPLE.areaArmy}", sizeM2: 120 }) { id } }`)).createProperty.id;
        const offer = await createListing(probe.moved, { property, price: 1_600_000 });
        await runMatch();
        if ((await matchesOf(offer)).length) throw new Error('a listing in شارع الجيش matched a وسط البلد wish');
        await gql(`mutation { updateProperty(id: "${property}", data: { areaId: "${SAMPLE.areaCenter}" }) { id } }`);
        const moved = await updatedAt('properties', property);
        if ((await updatedAt('listings', offer)) >= moved) throw new Error('the listing was saved after its property moved');
        const summary = await runMatch(moved + RECENT_MS);
        if (summary.read.changedProperties < 1) throw new Error(`the run saw no changed property: ${JSON.stringify(summary.read)}`);
        if ((await matchesOf(offer)).length !== 1) throw new Error('a listing whose property moved into the wish\'s area did not match');
      },
    },
    {
      name: 'cleanup-leads',
      async run({ page }) {
        await removeProbes();
        await openToday(page);
        await expectDecision(page, followUpKey(SAMPLE.buyer), 'the sample buyer\'s follow-up still in القرارات');
        await expectNoDecision(page, followUpKey(ids.seller), 'the probe seller after cleanup', queueKeys);
        await expectNoDecisionText(page, [probe.control], 'القرارات after cleanup');
        const left = await gql(`{ wishes(filter: { name: { eq: ${JSON.stringify(probe.wish)} } }) { totalCount } }`);
        if (left.wishes.totalCount) throw new Error('the probe wish is still live after cleanup');
        // A match job between the trash and this read must not bring a probe Match back.
        await runMatch();
        if (sampleBefore !== null && (await sampleMatches()) !== sampleBefore) throw new Error("the sample wish's matches changed: the handoff shows them");
        await shot(page, 'cleanup-leads');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'leads', order: 30, steps: leadsSteps };
