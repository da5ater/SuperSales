// The match jobs' reads and writes around the pure rules in src/jobs/match.ts. Both jobs run this: the
// five-minute one over what changed in its window, the nightly one over everything. Each run first keeps the
// offered log in step with the matches (src/jobs/proposals.ts), then leaves out every pair already matched or
// proposed. A Match id comes from the
// pair, and existing ids (trashed ones included) are never created again, so overlapping windows, a rerun,
// or the two jobs at once end with one Match per pair.
import { matchesCreated } from 'src/command-center/crm/events';
import { emitFromJob } from 'src/command-center/emit';
import { amount, chunks, createOnce, type createApi, type Money, WITH_DELETED } from 'src/jobs/api';
import { type DealType, type PriceUnit } from 'src/jobs/market';
import {
  drainMatches,
  indexOffers,
  pairKey,
  type NewMatch,
  type OfferIndex,
  type OfferRow,
  planMatches,
  type PaymentMode,
  sightingTotal,
  SIGHTING_DAYS,
  type WishRow,
} from 'src/jobs/match';
import { type MatchState, nameProposals, type ProposedPair, proposedPairs, syncProposals } from 'src/jobs/proposals';
import { NO_RUN, type Run } from 'src/running/track';

type Api = ReturnType<typeof createApi>;

export type Wish = {
  id: string;
  status: string;
  dealType: DealType;
  propertyTypes: string[] | null;
  budgetMin: Money;
  budgetMax: Money;
  paymentMode: PaymentMode;
  downPaymentMax: Money;
  installmentYearsMin: number | null;
  buyer: {
    id: string;
    buyerStage: string | null;
    name: { firstName: string; lastName: string };
    downPaymentAffordable: Money;
    installmentYearsNeeded: number | null;
  } | null;
  wishAreas: { edges: { node: { areaId: string | null } }[] };
};
type Property = { propertyType: string; areaId: string | null; sizeM2: number | null } | null;
export type Listing = {
  id: string;
  name: string | null;
  status: string;
  dealType: DealType;
  askingPrice: Money;
  downPaymentPercent: number | null;
  installmentYears: number | null;
  ownerId: string | null;
  property: Property;
};
// A group's sighting has no Property and carries the post's type, area and size itself (B15 slice 4, #80).
export type Sighting = {
  id: string;
  name: string | null;
  seenAt: string;
  dealType: DealType;
  price: Money;
  priceUnit: PriceUnit;
  posterId: string | null;
  propertyType: string | null;
  areaId: string | null;
  sizeM2: number | null;
  property: Property;
};

const MONEY = '{ amountMicros currencyCode }';
export const WISH_FIELDS = `id status dealType propertyTypes budgetMin ${MONEY} budgetMax ${MONEY} paymentMode downPaymentMax ${MONEY}
  installmentYearsMin buyer { id buyerStage name { firstName lastName } downPaymentAffordable ${MONEY} installmentYearsNeeded } wishAreas(first: 200) { edges { node { areaId } } }`;
const PROPERTY = 'property { propertyType areaId sizeM2 }';
export const LISTING_FIELDS = `id name status dealType askingPrice ${MONEY} downPaymentPercent installmentYears ownerId ${PROPERTY}`;
export const SIGHTING_FIELDS = `id name seenAt dealType price ${MONEY} priceUnit posterId propertyType areaId sizeM2 ${PROPERTY}`;
const MATCH_FIELDS = 'id name status updatedAt deletedAt buyerId listingId sightingId';
const PROPOSAL_FIELDS = 'buyerId listingId';

type MatchRecord = MatchState & { deletedAt: string | null; sightingId: string | null };

// The buyer-offer pairs of these matches, trashed ones included: a pair dismissed once stays dismissed for
// the buyer's other wishes too.
const matchedPairs = (matches: readonly MatchRecord[]) =>
  matches.flatMap((m) => {
    const offerId = m.listingId ?? m.sightingId;
    return m.buyerId && offerId ? [pairKey(m.buyerId, offerId)] : [];
  });

export const wishRow = (w: Wish): WishRow => ({
  id: w.id,
  buyerId: w.buyer?.id ?? null,
  buyerName: w.buyer ? `${w.buyer.name.firstName} ${w.buyer.name.lastName}`.trim() : '',
  buyerLost: w.buyer?.buyerStage === 'LOST',
  active: w.status === 'ACTIVE',
  dealType: w.dealType,
  propertyTypes: w.propertyTypes ?? [],
  areaIds: w.wishAreas.edges.flatMap((e) => (e.node.areaId ? [e.node.areaId] : [])),
  budgetMin: amount(w.budgetMin),
  budgetMax: amount(w.budgetMax),
  paymentMode: w.paymentMode,
  // A wish's own cap wins; left empty, the buyer's money on their lead stands for it (#60).
  downPaymentMax: amount(w.downPaymentMax) ?? (w.buyer ? amount(w.buyer.downPaymentAffordable) : null),
  installmentYearsMin: w.installmentYearsMin ?? w.buyer?.installmentYearsNeeded ?? null,
});

export const listingRow = (l: Listing): OfferRow => {
  const asking = amount(l.askingPrice);
  return {
    kind: 'listing',
    id: l.id,
    name: l.name ?? '',
    live: l.status === 'AVAILABLE',
    dealType: l.dealType,
    personId: l.ownerId,
    propertyType: l.property?.propertyType ?? null,
    areaId: l.property?.areaId ?? null,
    total: typeof asking === 'number' && asking <= 0 ? null : asking,
    downPaymentShare: l.downPaymentPercent,
    installmentYears: l.installmentYears,
  };
};

// Field by field, the Property's value wins and the sighting's own fills a gap: a hand-entered sighting matches
// as before, and a group's sighting linked to a Property later keeps what the Property leaves empty.
export const sightingRow = (s: Sighting, now: Date): OfferRow => ({
  kind: 'sighting',
  id: s.id,
  name: s.name ?? '',
  live: now.getTime() - new Date(s.seenAt).getTime() <= SIGHTING_DAYS * 86_400_000,
  dealType: s.dealType,
  personId: s.posterId,
  propertyType: s.property?.propertyType ?? s.propertyType,
  areaId: s.property?.areaId ?? s.areaId,
  total: sightingTotal(amount(s.price), s.priceUnit, s.property?.sizeM2 ?? s.sizeM2),
  downPaymentShare: null,
  installmentYears: null,
});

// New Matches one create holds; a run creates batch after batch until its limit or its time budget is spent,
// and the next runs take the rest.
export const MATCH_BATCH = 1000;
// Share of a job's timeout spent creating batches; the rest is margin for the batch in flight.
export const BUDGET_SHARE = 0.8;
// Each created record leaves its event payloads in Twenty's finished-job history in Redis for 4 hours: about
// 4 KB a Match (3,750 Matches plus 545 other probes took the dev Redis from 61 to 78 MB, B6a fix round).
// 62,750 Matches at once filled the dev stack's 128 MB Redis and stopped every write. These limits keep a
// night plus the three five-minute runs that see one burst under 40 MB, whatever the time allows.
export const NIGHTLY_LIMIT = 5000;
export const RECENT_LIMIT = 1000;

// Creates the Matches, each pair once ever (createOnce), and reports each as a crm.match.created event in the
// same run. The events go first: a run that stops before the Matches plans them again next time, and their
// event ids are already there. Events that cannot be written are counted, and the Matches are still made.
export const createMatches = async (api: Api, rows: readonly NewMatch[]): Promise<{ created: number; eventsFailed: number }> => {
  const { failed } = await emitFromJob(api, matchesCreated(rows, new Date()));
  return { created: await createOnce(api, 'Match', 'Matches', rows), eventsFailed: failed };
};

// A Match put in the trash (Twenty's delete) is a dismissed one. It comes back out as DISMISSED (اتشالت):
// out of the trash, Twenty's purge never destroys it, so its pair is never matched again. A Match whose
// wish, buyer or offer is in the trash too stays there. Status first, while still trashed, so a run that
// stops between the two writes leaves a trashed DISMISSED Match, which the next run restores.
const keepDismissed = async (api: Api): Promise<number> => {
  type Trashed = { id: string; status: string; wish: unknown; buyer: unknown; listing: unknown; sighting: unknown };
  const trashed = await api.readAll<Trashed>(
    'matches',
    'id status wish { id } buyer { id } listing { id } sighting { id }',
    '{ deletedAt: { is: NOT_NULL } }',
  );
  const keep = trashed.filter((m) => m.wish && m.buyer && (m.listing || m.sighting));
  await api.updateByValue(
    'Match',
    'Matches',
    keep.filter((m) => m.status !== 'DISMISSED').map((m) => ({ id: m.id, value: 'DISMISSED' })),
    (status) => ({ status }),
    'deletedAt: { is: NOT_NULL }',
  );
  for (const ids of chunks(keep.map((m) => m.id))) {
    await api.gql('mutation($ids: [UUID!]) { restoreMatches(filter: { id: { in: $ids } }) { id } }', { ids });
  }
  return keep.length;
};

// A WishArea added on the Wish page has no name (stored as NULL), so the page's areas card would read
// "Untitled": give it its area's name. Only empty names are written, so a name someone typed stays.
const nameWishAreas = async (api: Api): Promise<number> => {
  const unnamed = await api.readAll<{ id: string; area: { name: string | null } | null }>(
    'wishAreas',
    'id area { name }',
    '{ areaId: { is: NOT_NULL }, name: { is: NULL } }',
  );
  return api.updateByValue(
    'WishArea',
    'WishAreas',
    unnamed.flatMap((a) => (a.area?.name ? [{ id: a.id, value: a.area.name }] : [])),
    // No "name is empty" guard on the write: Twenty 2.9 builds that filter on an app object's update against
    // the wrong table alias ("missing FROM-clause entry"). A name typed between this read and the write is lost.
    (name) => ({ name }),
  );
};

const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);
const unique = <T extends { id: string }>(rows: readonly T[]) => [...new Map(rows.map((r) => [r.id, r])).values()];

// Every AVAILABLE listing and every sighting seen within SIGHTING_DAYS, as offers. group-sort reads them too, to
// give a group's request its top matches.
export const readLiveOffers = async (api: Api, now: Date): Promise<OfferRow[]> => {
  const fresh = new Date(now.getTime() - SIGHTING_DAYS * 86_400_000).toISOString();
  return [
    ...(await api.readAll<Listing>('listings', LISTING_FIELDS, '{ status: { eq: AVAILABLE } }')).map(listingRow),
    ...(await api.readAll<Sighting>('sightings', SIGHTING_FIELDS, `{ seenAt: { gte: "${fresh}" } }`)).map((s) => sightingRow(s, now)),
  ];
};

// `since` null: every live offer against every active wish. Otherwise only pairs where one side changed at
// or after `since`. A changed offer is a listing or sighting edited, or one whose Property was (its area,
// type or size); it meets every active wish. A changed wish is a wish edited, one whose areas were, or one
// whose buyer was (a buyer back from LOST); it meets every live offer. Creates at most `limit` Matches, and
// starts no batch once `budgetMs` is spent, or once someone pressed أوقف on شغال دلوقتي.
export const runMatch = async (
  api: Api,
  { now, since, budgetMs, limit }: { now: Date; since: Date | null; budgetMs: number; limit: number },
  run: Run = NO_RUN,
) => {
  const started = Date.now();
  run.step('بقرا العروض والطلبات اللي اتغيرت');
  const changed = since ? `updatedAt: { gte: "${since.toISOString()}" }` : null;

  const dismissed = await keepDismissed(api);
  const areasNamed = await nameWishAreas(api);
  const proposalsNamed = await nameProposals(api);

  const liveOffers = () => readLiveOffers(api, now);
  const activeWishes = async () => (await api.readAll<Wish>('wishes', WISH_FIELDS, '{ status: { eq: ACTIVE } }')).map(wishRow);
  const matchesWhereIn = (field: string, values: readonly string[], extra = WITH_DELETED) => api.readWhereIn<MatchRecord>('matches', MATCH_FIELDS, field, values, extra);
  const proposalsWhereIn = (field: string, values: readonly string[]) => api.readWhereIn<ProposedPair>('proposals', PROPOSAL_FIELDS, field, values);
  const live = (matches: readonly MatchRecord[]) => matches.filter((m) => m.deletedAt === null);

  let groups: (readonly [WishRow, OfferIndex])[];
  let known: MatchRecord[];
  let proposals: ProposedPair[];
  let read: Record<string, number>;
  let synced: Awaited<ReturnType<typeof syncProposals>>;
  if (!changed) {
    known = await api.readAll<MatchRecord>('matches', MATCH_FIELDS, `{ ${WITH_DELETED} }`);
    proposals = await api.readAll<ProposedPair>('proposals', PROPOSAL_FIELDS);
    synced = await syncProposals(api, live(known), proposedPairs(proposals));
    const [wishes, offers] = [await activeWishes(), await liveOffers()];
    const index = indexOffers(offers);
    groups = wishes.map((w) => [w, index] as const);
    read = { wishes: wishes.length, offers: offers.length, proposals: proposals.length };
  } else {
    // Matches someone moved past جديدة, and NEW ones on a listing someone logged a Proposal for, in the window.
    const newProposals = await api.readAll<ProposedPair>('proposals', PROPOSAL_FIELDS, `{ ${changed} }`);
    const toSync = unique([
      ...(await api.readAll<MatchRecord>('matches', MATCH_FIELDS, `{ ${changed} }`)),
      ...(await matchesWhereIn('listingId', [...new Set(newProposals.flatMap((p) => (p.listingId ? [p.listingId] : [])))], 'status: { eq: NEW }')),
    ]);
    const syncBuyers = [...new Set(toSync.flatMap((m) => (m.buyerId ? [m.buyerId] : [])))];
    synced = await syncProposals(api, toSync, proposedPairs(await proposalsWhereIn('buyerId', syncBuyers)));

    const propertyIds = ids(await api.readAll<{ id: string }>('properties', 'id', `{ ${changed} }`));
    const listings = unique([
      ...(await api.readAll<Listing>('listings', LISTING_FIELDS, `{ ${changed} }`)),
      ...(await api.readWhereIn<Listing>('listings', LISTING_FIELDS, 'propertyId', propertyIds)),
    ]);
    const sightings = unique([
      ...(await api.readAll<Sighting>('sightings', SIGHTING_FIELDS, `{ ${changed} }`)),
      ...(await api.readWhereIn<Sighting>('sightings', SIGHTING_FIELDS, 'propertyId', propertyIds)),
    ]);
    const changedOffers = [...listings.map(listingRow), ...sightings.map((s) => sightingRow(s, now))];

    const buyerIds = ids(await api.readAll<{ id: string }>('people', 'id', `{ ${changed} }`));
    const changedWishIds = new Set([
      ...ids(await api.readAll<{ id: string }>('wishes', 'id', `{ ${changed} }`)),
      ...(await api.readAll<{ wishId: string | null }>('wishAreas', 'wishId', `{ ${changed} }`)).flatMap((a) => (a.wishId ? [a.wishId] : [])),
      ...ids(await api.readWhereIn<{ id: string }>('wishes', 'id', 'buyerId', buyerIds, 'status: { eq: ACTIVE }')),
    ]);
    const changedWishes = (await api.readWhereIn<Wish>('wishes', WISH_FIELDS, 'id', [...changedWishIds])).map(wishRow);
    const wishBuyers = [...new Set(changedWishes.flatMap((w) => (w.buyerId ? [w.buyerId] : [])))];

    const changedIndex = indexOffers(changedOffers);
    const others = changedIndex.size ? (await activeWishes()).filter((w) => !changedWishIds.has(w.id)) : [];
    const offers = changedWishes.length ? await liveOffers() : [];
    const liveIndex = indexOffers(offers);
    groups = [...changedWishes.map((w) => [w, liveIndex] as const), ...others.map((w) => [w, changedIndex] as const)];
    // Every match and proposal a planned pair could collide with: those of the changed wishes and their buyers
    // (any wish of theirs), and those of the changed offers (any buyer).
    known = [
      ...(await matchesWhereIn('wishId', [...changedWishIds])),
      ...(await matchesWhereIn('buyerId', wishBuyers)),
      ...(await matchesWhereIn('listingId', ids(listings))),
      ...(await matchesWhereIn('sightingId', ids(sightings))),
    ];
    proposals = [...(await proposalsWhereIn('buyerId', wishBuyers)), ...(await proposalsWhereIn('listingId', ids(listings)))];
    read = {
      changedOffers: changedOffers.length,
      changedWishes: changedWishes.length,
      changedPeople: buyerIds.length,
      changedProperties: propertyIds.length,
      wishes: others.length,
      offers: offers.length,
      proposals: newProposals.length,
    };
  }

  const taken = new Set([...matchedPairs(known), ...proposedPairs(proposals), ...synced.pairs]);
  let eventsFailed = 0;
  let matchesSoFar = 0;
  run.step('بطابق');
  const { created, batches, deferred } = await drainMatches(planMatches(groups, new Set(ids(known)), taken), {
    batch: MATCH_BATCH,
    limit,
    create: async (rows) => {
      const batch = await createMatches(api, rows);
      eventsFailed += batch.eventsFailed;
      matchesSoFar += batch.created;
      run.step(`عملت ${matchesSoFar} مطابقة من ${limit} في المرة`, (matchesSoFar / limit) * 100);
      return batch.created;
    },
    outOfTime: () => Date.now() - started > budgetMs || run.stopRequested,
  });
  return {
    read,
    created,
    batches,
    deferred,
    eventsFailed,
    dismissed,
    areasNamed,
    proposalsLogged: synced.logged,
    matchesMarkedOffered: synced.marked,
    proposalsNamed,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };
};
