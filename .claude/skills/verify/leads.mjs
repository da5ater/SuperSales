// Steps for leads (features/leads.md): the buyers' and sellers' boards by stage, a stage moved on the Person
// page, a Wish with an area, the match jobs (a match, no match, a sighting match, one match per pair ever),
// and the اليوم sections مطابقات جديدة and متابعات النهارده. Probes use the sample's flat (an apartment of 120 m²
// in وسط البلد) and land (شارع الجيش); every probe name is unique per run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const BUYER_STAGES = ['اتواصل', 'مؤهل', 'مكالمة محجوزة', 'اتكلمنا', 'وافق على العمولة', 'معاينة', 'صفقة', 'ضاع'];
const SAMPLE = {
  areaCenter: 'a1a00000-0000-4000-8000-000001000001',
  flat: 'a1a00000-0000-4000-8000-000002000001',
  buyer: 'a1a00000-0000-4000-8000-000006000004',
  land: 'a1a00000-0000-4000-8000-000002000003',
};
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';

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
  };
  const matchName = (offer) => `${probe.buyer} ← ${offer}`;
  const { graphql, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const ids = { buyer: null, seller: null, wish: null };

  const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;
  const createListing = async (name, { property = SAMPLE.flat, dealType = 'SALE', price }) =>
    (await gql(`mutation { createListing(data: { name: ${JSON.stringify(name)}, propertyId: "${property}", dealType: ${dealType},
      status: AVAILABLE, askingPrice: ${egp(price)} }) { id } }`)).createListing.id;
  const createSighting = async (name, { price, unit }) =>
    (await gql(`mutation { createSighting(data: { name: ${JSON.stringify(name)}, propertyId: "${SAMPLE.flat}", source: FACEBOOK_GROUP,
      dealType: SALE, priceUnit: ${unit}, price: ${egp(price)} }) { id } }`)).createSighting.id;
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
  // A table row on اليوم by its record's id.
  const row = (page, id) => page.locator(`[data-testid="row-id-${id}"]`);
  const expectRow = async (page, id, what) => {
    try { await row(page, id).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const openToday = async (page, section) => {
    await page.getByText('اليوم', { exact: true }).first().click();
    await page.waitForURL(/\/page\/[0-9a-f-]{36}/);
    await page.reload();
    await expectText(page, section, `the ${section} section on اليوم after a reload`);
  };
  const runMatch = async () => {
    const summary = await runJob('match-recent');
    if (!summary || summary.created === undefined) throw new Error(`match-recent returned ${JSON.stringify(summary)}`);
    return summary;
  };

  // Soft-deletes the probes through the API (Twenty's own delete); safe to run twice or with nothing created.
  const removeProbes = async () => {
    const remove = async (plural, singular, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: ${filter}) { edges { node { id } } } }`);
      for (const { node } of found.edges) await gql(`mutation { delete${singular}(id: "${node.id}") { id } }`);
    };
    const offers = [probe.listing, probe.control, probe.rent, probe.otherArea];
    const posts = [probe.perM2, probe.overBudget];
    const wishes = (await gql(`{ wishes(filter: { name: { eq: ${JSON.stringify(probe.wish)} } }) { edges { node { id } } } }`)).wishes.edges.map((e) => e.node.id);
    for (const wishId of wishes) {
      await remove('matches', 'Match', `{ wishId: { eq: "${wishId}" } }`);
      await remove('wishAreas', 'WishArea', `{ wishId: { eq: "${wishId}" } }`);
    }
    // The sample buyer's wish matches some probe offers too.
    const offerIds = async (plural) =>
      (await gql(`{ ${plural}(filter: { name: { in: ${JSON.stringify(plural === 'listings' ? offers : posts)} }, ${ANY_STATE} }) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
    // Twenty rejects an empty "in" list, so a side with no probe offers is left out of the filter.
    const bySide = [['listingId', await offerIds('listings')], ['sightingId', await offerIds('sightings')]].filter(([, list]) => list.length);
    if (bySide.length) await remove('matches', 'Match', `{ or: [${bySide.map(([field, list]) => `{ ${field}: { in: ${JSON.stringify(list)} } }`).join(', ')}] }`);
    await remove('wishes', 'Wish', `{ name: { eq: ${JSON.stringify(probe.wish)} } }`);
    await remove('listings', 'Listing', `{ name: { in: ${JSON.stringify(offers)} } }`);
    await remove('sightings', 'Sighting', `{ name: { in: ${JSON.stringify(posts)} } }`);
    for (const p of [buyer, seller]) {
      await remove('people', 'Person', `{ name: { firstName: { eq: ${JSON.stringify(p.first)} }, lastName: { eq: ${JSON.stringify(p.last)} } } }`);
    }
  };

  const steps = [
    {
      // A buyer made on the board, in its first column, is a buyer at that stage.
      name: 'leads-buyers-board',
      async run({ page }) {
        await openPeopleView(page, 'المشترين');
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
        await page.reload();
        await expectColumn(page, probe.buyer, BUYER_STAGES[0], BUYER_STAGES);
        const person = await personId(buyer.first, buyer.last);
        if (person?.buyerStage !== 'STARTED') throw new Error(`the server holds buyerStage ${person?.buyerStage} for the new buyer, expected STARTED`);
        ids.buyer = person.id;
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
        await page.getByRole('button', { name: 'Create new طلب' }).click();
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
      // A matching listing pops up on اليوم; later price edits add nothing, and a trashed match stays trashed.
      name: 'wish-auto-match',
      async run({ page }) {
        const listing = await createListing(probe.listing, { price: 1_900_000 });
        await runMatch();
        let found = await matchesOf(listing);
        if (found.length !== 1 || found[0].fit !== 'EXACT' || found[0].sightingId) throw new Error(`expected one EXACT listing match, found ${JSON.stringify(found)}`);
        await openToday(page, 'مطابقات جديدة');
        await expectText(page, matchName(probe.listing), 'the new match on اليوم');
        await shot(page, 'wish-auto-match');
        await gql(`mutation { updateListing(id: "${listing}", data: { askingPrice: ${egp(2_150_000)} }) { id } }`);
        await runMatch();
        found = await matchesOf(listing);
        if (found.length !== 1 || found[0].fit !== 'EXACT') throw new Error(`a price edit changed the matches: ${JSON.stringify(found)}`);
        await gql(`mutation { deleteMatch(id: "${found[0].id}") { id } }`);
        await gql(`mutation { updateListing(id: "${listing}", data: { askingPrice: ${egp(1_950_000)} }) { id } }`);
        await runMatch();
        found = await matchesOf(listing);
        if (found.length !== 1 || !found[0].deletedAt) throw new Error(`a trashed match came back: ${JSON.stringify(found)}`);
        await openToday(page, 'مطابقات جديدة');
        await page.locator('[data-testid^="row-id-"]').first().waitFor();
        await expectNoText(page, [matchName(probe.listing)], 'اليوم (a trashed match)');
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
      // a post at 2.15M, within 10% over the budget, matches as فوق الميزانية.
      name: 'sighting-match',
      async run() {
        const perM2 = await createSighting(probe.perM2, { price: 15_000, unit: 'PER_M2' });
        const over = await createSighting(probe.overBudget, { price: 2_150_000, unit: 'TOTAL' });
        await runMatch();
        const [a, b] = [await matchesOf(perM2), await matchesOf(over)];
        if (a.length !== 1 || a[0].sightingId !== perM2 || a[0].listingId !== null || a[0].fit !== 'EXACT') throw new Error(`per-m² post: ${JSON.stringify(a)}`);
        if (b.length !== 1 || b[0].fit !== 'OVER_BUDGET') throw new Error(`over-budget post: ${JSON.stringify(b)}`);
      },
    },
    {
      // Due follow-ups head اليوم for buyers and sellers alike; a lost buyer leaves it. Rows are found by the
      // person's id: their names also show in the matches section.
      name: 'today-follow-ups',
      async run({ page }) {
        const yesterday = new Date(Date.now() - 86400000).toISOString();
        for (const id of [ids.buyer, ids.seller]) await gql(`mutation { updatePerson(id: "${id}", data: { followUpAt: "${yesterday}" }) { id } }`);
        await openToday(page, 'متابعات النهارده');
        await expectRow(page, ids.buyer, 'the buyer under متابعات النهارده');
        await expectRow(page, ids.seller, 'the seller (no buyer stage) under متابعات النهارده');
        await shot(page, 'today-follow-ups');
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: LOST }) { id } }`);
        await openToday(page, 'متابعات النهارده');
        await expectRow(page, ids.seller, 'the seller still under متابعات النهارده');
        if (await row(page, ids.buyer).count()) throw new Error('a lost buyer is still under متابعات النهارده after a reload');
      },
    },
    {
      name: 'cleanup-leads',
      async run({ page }) {
        await removeProbes();
        await openToday(page, 'متابعات النهارده');
        await expectRow(page, SAMPLE.buyer, 'the sample buyer still under متابعات النهارده');
        if (await row(page, ids.seller).count()) throw new Error('the probe seller is still on اليوم after cleanup and a reload');
        await expectNoText(page, [matchName(probe.control), `هالة (عينة) ← ${probe.control}`], 'اليوم after cleanup');
        const left = await gql(`{ wishes(filter: { name: { eq: ${JSON.stringify(probe.wish)} } }) { totalCount } }`);
        if (left.wishes.totalCount) throw new Error('the probe wish is still live after cleanup');
        await shot(page, 'cleanup-leads');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};
