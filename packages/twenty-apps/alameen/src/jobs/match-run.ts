// The match jobs' reads and writes around the pure rules in src/jobs/match.ts. Both jobs run this: the
// five-minute one over what changed in its window, the nightly one over everything. A Match id comes from the
// pair, and existing ids (trashed ones included) are never created again, so overlapping windows, a rerun,
// or the two jobs at once end with one Match per pair.
import { amount, chunks, type createApi, type Money, WITH_DELETED } from 'src/jobs/api';
import { type DealType, type PriceUnit } from 'src/jobs/market';
import {
  drainMatches,
  indexOffers,
  type NewMatch,
  type OfferIndex,
  type OfferRow,
  planMatches,
  type PaymentMode,
  sightingTotal,
  SIGHTING_DAYS,
  type WishRow,
} from 'src/jobs/match';

type Api = ReturnType<typeof createApi>;

type Wish = {
  id: string;
  status: string;
  dealType: DealType;
  propertyTypes: string[] | null;
  budgetMin: Money;
  budgetMax: Money;
  paymentMode: PaymentMode;
  downPaymentMax: Money;
  installmentYearsMin: number | null;
  buyer: { id: string; buyerStage: string | null; name: { firstName: string; lastName: string } } | null;
  wishAreas: { edges: { node: { areaId: string | null } }[] };
};
type Property = { propertyType: string; areaId: string | null; sizeM2: number | null } | null;
type Listing = {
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
type Sighting = {
  id: string;
  name: string | null;
  seenAt: string;
  dealType: DealType;
  price: Money;
  priceUnit: PriceUnit;
  posterId: string | null;
  property: Property;
};

const MONEY = '{ amountMicros currencyCode }';
const WISH_FIELDS = `id status dealType propertyTypes budgetMin ${MONEY} budgetMax ${MONEY} paymentMode downPaymentMax ${MONEY}
  installmentYearsMin buyer { id buyerStage name { firstName lastName } } wishAreas(first: 200) { edges { node { areaId } } }`;
const PROPERTY = 'property { propertyType areaId sizeM2 }';
const LISTING_FIELDS = `id name status dealType askingPrice ${MONEY} downPaymentPercent installmentYears ownerId ${PROPERTY}`;
const SIGHTING_FIELDS = `id name seenAt dealType price ${MONEY} priceUnit posterId ${PROPERTY}`;

const wishRow = (w: Wish): WishRow => ({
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
  downPaymentMax: amount(w.downPaymentMax),
  installmentYearsMin: w.installmentYearsMin,
});

const listingRow = (l: Listing): OfferRow => {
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

const sightingRow = (s: Sighting, now: Date): OfferRow => ({
  kind: 'sighting',
  id: s.id,
  name: s.name ?? '',
  live: now.getTime() - new Date(s.seenAt).getTime() <= SIGHTING_DAYS * 86_400_000,
  dealType: s.dealType,
  personId: s.posterId,
  propertyType: s.property?.propertyType ?? null,
  areaId: s.property?.areaId ?? null,
  total: sightingTotal(amount(s.price), s.priceUnit, s.property?.sizeM2 ?? null),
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

const DUPLICATE = 'A duplicate entry was detected';

// Creates the rows, MAX_ROWS per mutation. A create that hits an id another run made in between (the two
// jobs overlap) fails whole: the ids already there count as done and the rest is created again.
export const createMatches = async (api: Api, rows: readonly NewMatch[]): Promise<number> => {
  let created = 0;
  for (const chunk of chunks(rows)) {
    let left = chunk;
    for (let attempt = 1; left.length; attempt++) {
      try {
        created += await api.createMany('Match', 'Matches', left);
        left = [];
      } catch (error) {
        if (attempt === 3 || !String(error).includes(DUPLICATE)) throw error;
        const taken = new Set((await api.readWhereIn<{ id: string }>('matches', 'id', 'id', left.map((m) => m.id), WITH_DELETED)).map((m) => m.id));
        left = left.filter((m) => !taken.has(m.id));
      }
    }
  }
  return created;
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

// `since` null: every live offer against every active wish. Otherwise only pairs where one side changed at
// or after `since`. A changed offer is a listing or sighting edited, or one whose Property was (its area,
// type or size); it meets every active wish. A changed wish is a wish edited, one whose areas were, or one
// whose buyer was (a buyer back from LOST); it meets every live offer. Creates at most `limit` Matches, and
// starts no batch once `budgetMs` is spent.
export const runMatch = async (
  api: Api,
  { now, since, budgetMs, limit }: { now: Date; since: Date | null; budgetMs: number; limit: number },
) => {
  const started = Date.now();
  const fresh = new Date(now.getTime() - SIGHTING_DAYS * 86_400_000).toISOString();
  const changed = since ? `updatedAt: { gte: "${since.toISOString()}" }` : null;

  const dismissed = await keepDismissed(api);
  const areasNamed = await nameWishAreas(api);

  const liveOffers = async () => [
    ...(await api.readAll<Listing>('listings', LISTING_FIELDS, '{ status: { eq: AVAILABLE } }')).map(listingRow),
    ...(await api.readAll<Sighting>('sightings', SIGHTING_FIELDS, `{ seenAt: { gte: "${fresh}" } }`)).map((s) => sightingRow(s, now)),
  ];
  const activeWishes = async () => (await api.readAll<Wish>('wishes', WISH_FIELDS, '{ status: { eq: ACTIVE } }')).map(wishRow);
  const matchIds = async (field: string, values: readonly string[]) => ids(await api.readWhereIn<{ id: string }>('matches', 'id', field, values, WITH_DELETED));

  let groups: (readonly [WishRow, OfferIndex])[];
  let existing: string[];
  let read: Record<string, number>;
  if (!changed) {
    const [wishes, offers] = [await activeWishes(), await liveOffers()];
    const index = indexOffers(offers);
    groups = wishes.map((w) => [w, index] as const);
    existing = ids(await api.readAll<{ id: string }>('matches', 'id', `{ ${WITH_DELETED} }`));
    read = { wishes: wishes.length, offers: offers.length };
  } else {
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

    const changedIndex = indexOffers(changedOffers);
    const others = changedIndex.size ? (await activeWishes()).filter((w) => !changedWishIds.has(w.id)) : [];
    const offers = changedWishes.length ? await liveOffers() : [];
    const liveIndex = indexOffers(offers);
    groups = [...changedWishes.map((w) => [w, liveIndex] as const), ...others.map((w) => [w, changedIndex] as const)];
    existing = [
      ...(await matchIds('wishId', [...changedWishIds])),
      ...(await matchIds('listingId', ids(listings))),
      ...(await matchIds('sightingId', ids(sightings))),
    ];
    read = {
      changedOffers: changedOffers.length,
      changedWishes: changedWishes.length,
      changedPeople: buyerIds.length,
      changedProperties: propertyIds.length,
      wishes: others.length,
      offers: offers.length,
    };
  }

  const { created, batches, deferred } = await drainMatches(planMatches(groups, new Set(existing)), {
    batch: MATCH_BATCH,
    limit,
    create: (rows) => createMatches(api, rows),
    outOfTime: () => Date.now() - started > budgetMs,
  });
  return { read, created, batches, deferred, dismissed, areasNamed, apiCalls: api.calls(), ms: Date.now() - started };
};
