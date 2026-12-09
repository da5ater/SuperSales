// The match jobs' reads and writes around the pure rule in src/jobs/match.ts. Both jobs run this: the
// five-minute one over what changed in its window, the nightly one over everything. A Match id comes from the
// pair, and existing ids (trashed ones included) are never created again, so overlapping windows, a rerun,
// or the two jobs at once end with one Match per pair.
import { type createApi, egpAmount, type Money } from 'src/jobs/api';
import { type DealType, type PriceUnit } from 'src/jobs/market';
import {
  type NewMatch,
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
  installmentYearsMin buyer { id buyerStage name { firstName lastName } } wishAreas { edges { node { areaId } } }`;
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
  budgetMin: egpAmount(w.budgetMin),
  budgetMax: egpAmount(w.budgetMax),
  paymentMode: w.paymentMode,
  downPaymentMax: egpAmount(w.downPaymentMax),
  installmentYearsMin: w.installmentYearsMin,
});

const listingRow = (l: Listing): OfferRow => {
  const asking = egpAmount(l.askingPrice);
  return {
    kind: 'listing',
    id: l.id,
    name: l.name ?? '',
    live: l.status === 'AVAILABLE',
    dealType: l.dealType,
    personId: l.ownerId,
    propertyType: l.property?.propertyType ?? null,
    areaId: l.property?.areaId ?? null,
    total: asking !== null && asking > 0 ? asking : null,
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
  total: sightingTotal(egpAmount(s.price), s.priceUnit, s.property?.sizeM2 ?? null),
  downPaymentShare: null,
  installmentYears: null,
});

// New Matches one run creates at most. Every created record queues Twenty's event jobs, whose payloads Redis
// keeps: 62,750 Matches in one run (250 wishes x 251 listings, all fitting) filled the dev stack's 128 MB Redis
// and stopped every write (B6a perf run). The rest come on later runs: the next five-minute runs while the pair
// is in their window, else the nightly run.
export const MAX_NEW_MATCHES = 1000;

// Creates the planned Matches that do not exist yet, live or trashed, up to MAX_NEW_MATCHES. When another run
// created some of the same ids in between, the create fails on the duplicate id: read again and create what is
// still missing, once.
const createMissing = async (api: Api, planned: readonly NewMatch[]): Promise<{ created: number; deferred: number }> => {
  const missing = async () => {
    const existing = new Set((await api.readByIdsWithDeleted<{ id: string }>('matches', 'id', planned.map((m) => m.id))).map((m) => m.id));
    return planned.filter((m) => !existing.has(m.id));
  };
  const create = async () => {
    const rows = await missing();
    return { created: await api.createMany('Match', 'Matches', rows.slice(0, MAX_NEW_MATCHES)), deferred: Math.max(0, rows.length - MAX_NEW_MATCHES) };
  };
  try {
    return await create();
  } catch {
    return await create();
  }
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

// `since` null: every live offer against every active wish. Otherwise only pairs where one side changed at
// or after `since`: a changed offer against every active wish, a changed wish (or one whose areas changed)
// against every live offer.
export const runMatch = async (api: Api, { now, since }: { now: Date; since: Date | null }) => {
  const started = Date.now();
  const fresh = new Date(now.getTime() - SIGHTING_DAYS * 86_400_000).toISOString();
  const changed = since ? `updatedAt: { gte: "${since.toISOString()}" }` : null;

  const readOffers = async (filter: { listings: string; sightings: string }) => [
    ...(await api.readAll<Listing>('listings', LISTING_FIELDS, filter.listings)).map(listingRow),
    ...(await api.readAll<Sighting>('sightings', SIGHTING_FIELDS, filter.sightings)).map((s) => sightingRow(s, now)),
  ];
  const liveOffers = () => readOffers({ listings: '{ status: { eq: AVAILABLE } }', sightings: `{ seenAt: { gte: "${fresh}" } }` });
  const activeWishes = async () => (await api.readAll<Wish>('wishes', WISH_FIELDS, '{ status: { eq: ACTIVE } }')).map(wishRow);

  let pairs: (readonly [WishRow, OfferRow])[];
  let read: Record<string, number>;
  if (!changed) {
    const [wishes, offers] = [await activeWishes(), await liveOffers()];
    pairs = wishes.flatMap((w) => offers.map((o) => [w, o] as const));
    read = { wishes: wishes.length, offers: offers.length };
  } else {
    const changedOffers = await readOffers({ listings: `{ ${changed} }`, sightings: `{ ${changed} }` });
    const changedWishIds = new Set([
      ...(await api.readAll<{ id: string }>('wishes', 'id', `{ ${changed} }`)).map((w) => w.id),
      ...(await api.readAll<{ wishId: string | null }>('wishAreas', 'wishId', `{ ${changed} }`)).flatMap((a) => (a.wishId ? [a.wishId] : [])),
    ]);
    const wishes = changedOffers.length ? await activeWishes() : [];
    const changedWishes = changedWishIds.size
      ? (await api.readAll<Wish>('wishes', WISH_FIELDS, `{ id: { in: ${JSON.stringify([...changedWishIds])} } }`)).map(wishRow)
      : [];
    const offers = changedWishes.length ? await liveOffers() : [];
    pairs = [...changedOffers.flatMap((o) => wishes.map((w) => [w, o] as const)), ...changedWishes.flatMap((w) => offers.map((o) => [w, o] as const))];
    read = { changedOffers: changedOffers.length, changedWishes: changedWishes.length, wishes: wishes.length, offers: offers.length };
  }

  const planned = planMatches(pairs);
  const { created, deferred } = planned.length ? await createMissing(api, planned) : { created: 0, deferred: 0 };
  const areasNamed = await nameWishAreas(api);
  return { read, pairs: pairs.length, fits: planned.length, created, deferred, areasNamed, apiCalls: api.calls(), ms: Date.now() - started };
};
