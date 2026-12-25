// Steps for the event list (features/events.md): a buyer's stage moved on the Person page shows as one
// crm.lead.stage_changed row in الأحداث after a reload, linked to the person; a new listing and its price change
// come in through their triggers and an edit of another field does not; match-recent reports the Match it makes;
// replaying a trigger payload or rerunning the job adds no row. Probe names end in "تجربة <millis>"; the last
// step soft-deletes the probes and their events.
import { OURS, workspaceApi } from './api.mjs';

const SAMPLE = {
  areaCenter: 'a1a00000-0000-4000-8000-000001000001',
  flat: 'a1a00000-0000-4000-8000-000002000001',
};
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const EVENT_FIELDS = 'id name eventType version occurredAt createdAt subjectObject subjectId personId listingId propertyId actorId payload';
// A trigger runs within a few seconds (two queue hops and a node process); 30 s is the give-up point.
const EVENT_WAIT_MS = 30_000;

export const eventsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const buyer = { first: 'مشتري أحداث', last: `تجربة ${run}` };
  const probe = {
    buyer: `${buyer.first} ${buyer.last}`,
    listing: `عرض أحداث تجربة ${run}`,
    wish: `طلب أحداث تجربة ${run}`,
  };
  const { graphql, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const ids = { buyer: null, listing: null, wish: null, stageEvent: null };

  // The events matching a GraphQL filter literal, newest first.
  const events = async (filter) =>
    (await gql(`{ opsEvents(filter: ${filter}, orderBy: [{ occurredAt: DescNullsLast }], first: 200) { edges { node { ${EVENT_FIELDS} } } } }`)).opsEvents.edges.map(
      (e) => e.node,
    );
  const ofType = (type, more = '') => `{ eventType: { eq: "${type}" } ${more} }`;
  // Polls until the filter finds `count` events, then returns them; fails on more, or on fewer after the wait.
  const waitForEvents = async (filter, count, what) => {
    const deadline = Date.now() + EVENT_WAIT_MS;
    for (;;) {
      const found = await events(filter);
      if (found.length > count) throw new Error(`${what}: ${found.length} events, expected ${count}: ${found.map((e) => e.name).join(' | ')}`);
      if (found.length === count) return found;
      if (Date.now() > deadline) throw new Error(`${what}: ${found.length} events after ${EVENT_WAIT_MS / 1000} s, expected ${count}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  };
  // No event of the filter shows within a few seconds (a trigger would have fired by then).
  const expectNoEvent = async (filter, what) => {
    await new Promise((resolve) => setTimeout(resolve, 8000));
    const found = await events(filter);
    if (found.length) throw new Error(`${what}: found ${found.map((e) => e.name).join(' | ')}`);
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
  // The event list from the الأحداث menu item, reloaded, and the row of one event in it.
  const openEvents = async (page) => {
    await page.getByText('Events', { exact: true }).first().click();
    await page.waitForURL(/\/objects\/opsEvents/);
    await page.reload(); // rows from the server, not the client cache
  };
  const expectEventRow = async (page, event, linked) => {
    const row = page.locator(`[data-testid="row-id-${event.id}"]`).first();
    try { await row.waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`the event list does not show "${event.name}" after a reload`); }
    // Twenty renders the line inside <bdi>, and the line keeps the name isolated, so the Arabic reads right to left.
    if (!(await row.locator('bdi').filter({ hasText: event.name.slice(0, 8) }).count())) throw new Error(`"${event.name}" is not inside a <bdi>`);
    if (linked && !(await row.getByText(linked, { exact: true }).count())) throw new Error(`the row of "${event.name}" does not link ${linked}`);
  };

  // Soft-deletes the probes and every event about them; safe to run twice or with nothing created.
  const removeProbes = async () => {
    const remove = async (plural, mutation, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: ${filter}, first: 200) { edges { node { id } } } }`);
      const targets = found.edges.map((e) => e.node.id);
      if (targets.length) await gql(`mutation { ${mutation}(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
    };
    const wishes = (await gql(`{ wishes(filter: { name: { eq: ${JSON.stringify(probe.wish)} }, ${ANY_STATE} }) { edges { node { id } } } }`)).wishes.edges.map((e) => e.node.id);
    const listings = (await gql(`{ listings(filter: { name: { eq: ${JSON.stringify(probe.listing)} }, ${ANY_STATE} }) { edges { node { id } } } }`)).listings.edges.map((e) => e.node.id);
    const people = (await gql(`{ people(filter: { name: { firstName: { eq: ${JSON.stringify(buyer.first)} }, lastName: { eq: ${JSON.stringify(buyer.last)} } }, ${ANY_STATE} }) { edges { node { id } } } }`)).people.edges.map((e) => e.node.id);
    // Twenty rejects an empty "in" list, so a side with no probe is left out of the filter.
    const sides = [['wishId', wishes], ['listingId', listings]].filter(([, list]) => list.length);
    const matches = sides.length
      ? (await gql(`{ matches(filter: { or: [${sides.map(([field, list]) => `{ ${field}: { in: ${JSON.stringify(list)} } }`).join(', ')}], ${ANY_STATE} }, first: 200) { edges { node { id } } } }`)).matches.edges.map((e) => e.node.id)
      : [];
    await remove('wishes', 'deleteWishes', `{ name: { eq: ${JSON.stringify(probe.wish)} } }`);
    await remove('listings', 'deleteListings', `{ name: { eq: ${JSON.stringify(probe.listing)} } }`);
    for (const wishId of wishes) {
      await remove('matches', 'deleteMatches', `{ wishId: { eq: "${wishId}" } }`);
      await remove('wishAreas', 'deleteWishAreas', `{ wishId: { eq: "${wishId}" } }`);
    }
    // The sample wish (وسط البلد, 1M to 2M) matches the probe listing too.
    if (listings.length) await remove('matches', 'deleteMatches', `{ listingId: { in: ${JSON.stringify(listings)} } }`);
    await remove('people', 'deletePeople', `{ name: { firstName: { eq: ${JSON.stringify(buyer.first)} }, lastName: { eq: ${JSON.stringify(buyer.last)} } } }`);
    // The events about the probes, and any other whose line holds this run's stamp (every line names its record).
    await removeEventsAbout([...people, ...wishes, ...listings, ...matches]);
    await remove('opsEvents', 'deleteOpsEvents', `{ name: { like: "%تجربة ${run}%" } }`);
  };

  const steps = [
    {
      // The buyer is created through the API (crm.person.created), then moved from اتواصل to مؤهل on its Person
      // page, the way Mohamed moves a lead.
      name: 'events-stage-change',
      async run({ page }) {
        ids.buyer = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(buyer.first)}, lastName: ${JSON.stringify(buyer.last)} },
          buyerStage: STARTED, leadSource: SIGN }) { id } }`)).createPerson.id;
        await waitForEvents(ofType('crm.person.created', `, personId: { eq: "${ids.buyer}" }`), 1, 'the new buyer');
        await page.goto(`${FRONT}/object/person/${ids.buyer}`);
        await page.getByText('Client', { exact: true }).filter({ visible: true }).first().click();
        await chooseOnRecord(page, 'buyerStage', 'Qualified');
        const [event] = await waitForEvents(ofType('crm.lead.stage_changed', `, subjectId: { eq: "${ids.buyer}" }`), 1, 'the stage move');
        if (event.subjectObject !== 'person' || event.personId !== ids.buyer || event.version !== 1) throw new Error(`the stage event reads ${JSON.stringify(event)}`);
        if (event.payload.from !== 'STARTED' || event.payload.to !== 'QUALIFIED' || event.payload.side !== 'buyer') throw new Error(`the stage event's payload is ${JSON.stringify(event.payload)}`);
        if (!event.actorId) throw new Error('the stage event names no member, though a person made the change');
        if (!event.name.startsWith('مشتري اتنقل من اتواصل لـ مؤهل')) throw new Error(`the stage event's line is "${event.name}"`);
        ids.stageEvent = event;
        await openEvents(page);
        await expectEventRow(page, event, probe.buyer);
        console.log(`     ${event.name} (written ${Date.parse(event.createdAt) - Date.parse(event.occurredAt)} ms after the save)`);
        await shot(page, 'events-stage-change');
      },
    },
    {
      // A listing created on the sample flat, its asking price changed, then another field changed: two events,
      // not three (the price trigger listens to askingPrice only).
      name: 'events-listing-created',
      async run({ page }) {
        ids.listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(probe.listing)}, propertyId: "${SAMPLE.flat}", ownerId: "${ids.buyer}",
          dealType: SALE, status: AVAILABLE, askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" } }) { id } }`)).createListing.id;
        const [created] = await waitForEvents(ofType('crm.listing.created', `, listingId: { eq: "${ids.listing}" }`), 1, 'the new listing');
        if (created.propertyId !== SAMPLE.flat || created.personId !== ids.buyer) throw new Error(`the listing event links ${JSON.stringify(created)}`);
        await gql(`mutation { updateListing(id: "${ids.listing}", data: { askingPrice: { amountMicros: 1400000000000, currencyCode: "EGP" } }) { id } }`);
        const [price] = await waitForEvents(ofType('crm.listing.price_changed', `, listingId: { eq: "${ids.listing}" }`), 1, 'the price change');
        if (price.payload.from.amount !== 1_500_000 || price.payload.to.amount !== 1_400_000) throw new Error(`the price event's payload is ${JSON.stringify(price.payload)}`);
        await gql(`mutation { updateListing(id: "${ids.listing}", data: { negotiable: true }) { id } }`);
        // Only the listing's own events count: when match-recent's five-minute cron fires while the listing still
        // asks 1,500,000, it matches the sample wish (1.5M to 2M), and that crm.match.created names the listing too (#136).
        await expectNoEvent(`{ listingId: { eq: "${ids.listing}" }, eventType: { like: "crm.listing.%" }, and: [{ id: { neq: "${created.id}" } }, { id: { neq: "${price.id}" } }] }`, 'an edit of another field made a listing event');
        await openEvents(page);
        await expectEventRow(page, created, probe.listing);
        await expectEventRow(page, price, probe.listing);
        await shot(page, 'events-listing-created');
      },
    },
    {
      // A wish for the probe buyer on وسط البلد (1M to 2M): crm.wish.created; match-recent then matches it with
      // the probe listing and reports that Match as crm.match.created, in the same run.
      name: 'events-match-created',
      async run({ page }) {
        ids.wish = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(probe.wish)}, buyerId: "${ids.buyer}", status: ACTIVE, dealType: SALE,
          budgetMin: { amountMicros: 1000000000000, currencyCode: "EGP" }, budgetMax: { amountMicros: 2000000000000, currencyCode: "EGP" } }) { id } }`)).createWish.id;
        await gql(`mutation { createWishArea(data: { wishId: "${ids.wish}", areaId: "${SAMPLE.areaCenter}" }) { id } }`);
        await waitForEvents(ofType('crm.wish.created', `, subjectId: { eq: "${ids.wish}" }`), 1, 'the new wish');
        // The probe listing is the probe buyer's own (its owner, for the created event's person link), and a buyer
        // never matches their own offer (match.ts): give it no owner before matching. The owner is no watched field.
        await gql(`mutation { updateListing(id: "${ids.listing}", data: { ownerId: null }) { id } }`);
        await runJob('match-recent');
        const { matches } = await gql(`{ matches(filter: { wishId: { eq: "${ids.wish}" }, listingId: { eq: "${ids.listing}" } }) { edges { node { id name } } } }`);
        if (matches.edges.length !== 1) throw new Error(`match-recent made ${matches.edges.length} Matches of the probe wish and listing`);
        const match = matches.edges[0].node;
        // Written in the job's run: there when the run returns, no wait.
        const found = await events(ofType('crm.match.created', `, subjectId: { eq: "${match.id}" }`));
        if (found.length !== 1) throw new Error(`the Match has ${found.length} crm.match.created events, expected 1`);
        if (found[0].personId !== ids.buyer || found[0].listingId !== ids.listing) throw new Error(`the match event links ${JSON.stringify(found[0])}`);
        await openEvents(page);
        await expectEventRow(page, found[0], probe.listing);
        await shot(page, 'events-match-created');
      },
    },
    {
      // The stage move's trigger payload delivered again (Twenty retries a failed job up to 3 times) and the match
      // job run again: no new row.
      name: 'events-replay',
      async run() {
        const event = ids.stageEvent;
        const before = { buyerStage: event.payload.from, sellerStage: null, name: { firstName: buyer.first, lastName: buyer.last } };
        const after = { ...before, buyerStage: event.payload.to, createdAt: event.occurredAt, updatedAt: event.occurredAt };
        const payload = {
          name: 'person.updated',
          recordId: ids.buyer,
          workspaceMemberId: event.actorId,
          properties: { before: { ...before, createdAt: event.occurredAt, updatedAt: event.occurredAt }, after, updatedFields: ['buyerStage'] },
        };
        for (let i = 0; i < 2; i++) {
          const result = await runJob('crm-lead-stage-changed', payload);
          if (result.emitted !== 0) throw new Error(`the replay wrote ${result.emitted} events`);
        }
        await waitForEvents(ofType('crm.lead.stage_changed', `, subjectId: { eq: "${ids.buyer}" }`), 1, 'the stage move after two replays');
        const all = `{ personId: { eq: "${ids.buyer}" } }`;
        const count = (await events(all)).length;
        await runJob('match-recent');
        const again = (await events(all)).length;
        if (again !== count) throw new Error(`a second match-recent run took the buyer's events from ${count} to ${again}`);
        console.log(`     ${count} events about the probe buyer, unchanged by two replays and a rerun`);
      },
    },
    {
      name: 'cleanup-events',
      async run({ page }) {
        await removeProbes();
        const left = await events(`{ name: { like: "%تجربة ${run}%" } }`);
        if (left.length) throw new Error(`${left.length} probe events are still live after cleanup`);
        await openEvents(page);
        if (ids.stageEvent && (await page.locator(`[data-testid="row-id-${ids.stageEvent.id}"]`).count())) throw new Error('the stage event still shows after cleanup and a reload');
        await shot(page, 'cleanup-events');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'events', order: 60, steps: eventsSteps };
