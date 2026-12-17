// Steps for the موثّق badge on a listing (features/trust.md, #114 slice 1): three dated parts (papers seen on the
// property, our visit approved by Mohamed, the owner's last confirmation), the end date the listing-trust functions
// write, its lapse, and the صورة الزيارة decision only the Admin may approve. API-level, plus one look at the row on
// اليوم. Every state is proved by reading the server back, polling with a deadline for the async trigger functions.
import { OURS, untilServer, workspaceApi } from './api.mjs';
import { decisionRow, expectDecision, openToday } from './today.mjs';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const visitKey = (listingId) => `crm.visit.approve.${listingId}`;

export const trustSteps = ({ SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, route, removeEventsAbout, signIn } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const made = { listings: [], properties: [], keys: [] };
  const probe = {};

  const listingOf = async (id) =>
    (await gql(`{ listing(filter: { id: { eq: "${id}" } }) { id status dealType lastConfirmedAt visitedAt visitApprovedAt trustedUntil } }`)).listing;
  const plus = (iso, days) => new Date(Date.parse(iso) + days * DAY).getTime();
  // trustedUntil as the trust functions should leave it: null, or this moment.
  const untilTrusted = (what, want) =>
    untilServer(what, () => listingOf(probe.listing), (got) => (want === null ? got.trustedUntil === null : got.trustedUntil !== null && Date.parse(got.trustedUntil) === want), { seconds: 45 });
  const queueItem = async (key) => (await route('/decisions', { limit: 100_000 })).items.find((item) => item.key === key) ?? null;

  // GraphQL as a member (alameen/dev/accounts.json `ours.<account>`), answering errors too.
  const asMember = async (account, query) => {
    const res = await fetch(`${SERVER}/graphql`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await signIn(account)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    return res.json();
  };

  const removeProbes = async () => {
    const remove = async (plural, ids) => {
      if (ids.length) await gql(`mutation { delete${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    };
    await remove('Listings', made.listings);
    await remove('Properties', made.properties);
    if (made.keys.length) await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(made.keys)} } }) { id } }`);
    await removeEventsAbout([...made.listings, ...made.properties]);
  };

  const steps = [
    {
      // Papers seen and confirmed now, but no visit yet: no badge. A visit photo time alone is still no badge, and
      // asks Mohamed (صورة الزيارة) on اليوم.
      name: 'trust-visit-decision',
      async run({ page }) {
        const now = new Date().toISOString();
        probe.property = (await gql(`mutation { createProperty(data: { name: ${JSON.stringify(`عقار موثّق تجربة ${run}`)}, propertyType: APARTMENT,
          sizeM2: 120, papersCheckedAt: "${now}" }) { id } }`)).createProperty.id;
        made.properties.push(probe.property);
        probe.listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(`عرض موثّق تجربة ${run}`)}, propertyId: "${probe.property}",
          dealType: SALE, status: AVAILABLE, lastConfirmedAt: "${now}" }) { id } }`)).createListing.id;
        made.listings.push(probe.listing);
        probe.key = visitKey(probe.listing);
        made.keys.push(probe.key);

        probe.visitedAt = new Date(Date.now() - HOUR).toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { visitedAt: "${probe.visitedAt}" }) { id } }`);
        probe.item = await untilServer('the صورة الزيارة decision in the queue route', () => queueItem(probe.key), (item) => item !== null);
        if (probe.item.type !== 'visit.approve' || probe.item.approveLabel !== 'الصورة تمام' || Date.parse(probe.item.version) !== Date.parse(probe.visitedAt)) {
          throw new Error(`the visit decision reads ${JSON.stringify(probe.item)}`);
        }
        // The listing-trust run for the visit edit has had the time the decision took; the badge must still be off.
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const before = await listingOf(probe.listing);
        if (before.trustedUntil !== null || before.visitApprovedAt !== null) throw new Error(`an unapproved visit badged the listing: ${JSON.stringify(before)}`);

        await openToday(page);
        await expectDecision(page, probe.key, 'the صورة الزيارة row in القرارات');
        const row = decisionRow(page, probe.key).first();
        for (const text of ['صورة الزيارة', 'الصورة تمام']) {
          if (!(await row.getByText(text, { exact: true }).count())) throw new Error(`the visit row on اليوم has no "${text}"`);
        }
        await shot(page, 'trust-visit-decision');
      },
    },
    {
      // A seat reads the approval but cannot write it, through the API or through the queue route.
      name: 'trust-seat-cannot-approve',
      async run() {
        const direct = await asMember('agent', `mutation { updateListing(id: "${probe.listing}", data: { visitApprovedAt: "${new Date().toISOString()}" }) { id visitApprovedAt } }`);
        if (!direct.errors?.length) throw new Error(`the agent wrote visitApprovedAt: ${JSON.stringify(direct.data)}`);
        const read = await asMember('agent', `{ listing(filter: { id: { eq: "${probe.listing}" } }) { visitApprovedAt trustedUntil } }`);
        if (read.errors?.length) throw new Error(`the agent cannot read the badge fields: ${read.errors.map((e) => e.message).join(' | ')}`);
        const viaRoute = await route('/decisions/act', { key: probe.key, action: 'approve', version: probe.item.version }, 'agent');
        if (viaRoute.ok !== false) throw new Error(`the agent approved the visit through the queue: ${JSON.stringify(viaRoute)}`);
        const after = await listingOf(probe.listing);
        if (after.visitApprovedAt !== null) throw new Error(`visitApprovedAt is ${after.visitApprovedAt} after the agent tried`);
      },
    },
    {
      // Mohamed's الصورة تمام (the verify login is an Admin) completes the three parts: the badge holds 30 days from
      // the confirmation of a sale.
      name: 'trust-approve',
      async run() {
        const answer = await route('/decisions/act', { key: probe.key, action: 'approve', version: probe.item.version });
        if (answer.ok !== true) throw new Error(`الصورة تمام answered ${JSON.stringify(answer)}`);
        const listing = await listingOf(probe.listing);
        if (!listing.visitApprovedAt || Date.parse(listing.visitApprovedAt) < Date.parse(listing.visitedAt)) throw new Error(`the approval reads ${JSON.stringify(listing)}`);
        await untilTrusted('trustedUntil = lastConfirmedAt + 30 days', plus(listing.lastConfirmedAt, 30));
        if (await queueItem(probe.key)) throw new Error('the approved visit is still in the queue route');
        const again = await route('/decisions/act', { key: probe.key, action: 'approve', version: probe.item.version });
        if (again.ok !== false) throw new Error(`a second الصورة تمام answered ${JSON.stringify(again)}`);
      },
    },
    {
      // Confirmed 31 days ago: the end date is in the past (lapsed). A rent holds 14 days. Papers no longer seen:
      // no end date at all (the property's trigger).
      name: 'trust-lapse',
      async run() {
        const old = new Date(Date.now() - 31 * DAY).toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { lastConfirmedAt: "${old}" }) { id } }`);
        const lapsed = await untilTrusted('trustedUntil = an old confirmation + 30 days', plus(old, 30));
        if (Date.parse(lapsed.trustedUntil) > Date.now()) throw new Error(`a 31-day-old confirmation still badges until ${lapsed.trustedUntil}`);

        const fresh = new Date().toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { lastConfirmedAt: "${fresh}", dealType: RENT }) { id } }`);
        await untilTrusted('trustedUntil = lastConfirmedAt + 14 days for a rent', plus(fresh, 14));

        await gql(`mutation { updateProperty(id: "${probe.property}", data: { papersCheckedAt: null }) { id } }`);
        await untilTrusted('no end date once the papers part is gone', null);
      },
    },
    {
      name: 'cleanup-trust',
      async run() {
        await removeProbes();
        const left = made.listings.length ? (await gql(`{ listings(filter: { id: { in: ${JSON.stringify(made.listings)} } }) { totalCount } }`)).listings.totalCount : 0;
        if (left) throw new Error('the probe listing is left after cleanup');
        if (made.keys.length && (await queueItem(probe.key))) throw new Error('the probe decision is left in the queue');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs). After decisions (70), whose queue helpers it uses.
export const group = {
  name: 'trust',
  order: 75,
  steps: trustSteps,
  // The rule, the run and the triggers map to this group in scope-map.mjs (the realtor line and the decisions read
  // the rule too). The صورة الزيارة decision lives in crm/decisions.ts, whose row runs the decisions group.
  scope: [{ glob: 'packages/twenty-apps/alameen/src/decisions/gate.ts', why: 'approve needs update on the fields it writes' }],
};
