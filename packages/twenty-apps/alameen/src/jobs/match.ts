// Which offers meet which wishes, as pure functions. The match jobs read rows, call planMatches and create
// only the Matches it returns that do not exist yet, so a rerun creates nothing (src/jobs/match-run.ts). A buyer
// gets one Match per offer, and none for a listing they were already proposed (src/jobs/proposals.ts).
import { uid } from 'src/ids';
import { type DealType, type PriceUnit, QIRAT_M2 } from 'src/jobs/market';

export type Fit = 'EXACT' | 'OVER_BUDGET' | 'PRICE_UNKNOWN' | 'OTHER_CURRENCY';
export type PaymentMode = 'CASH' | 'INSTALLMENTS' | 'EITHER';

// An offer up to this share over the budget still matches, marked فوق الميزانية (Mohamed, 2026-12-09).
export const OVER_BUDGET_SHARE = 0.1;
// A sighting older than this is no longer on the market as far as matching goes.
export const SIGHTING_DAYS = 30;

// Money in EGP, null when empty, FOREIGN when entered in another currency: nothing compares across
// currencies, and a foreign amount is neither "no cap" nor "no price".
export const FOREIGN = 'FOREIGN';
export type Amount = number | null | typeof FOREIGN;

export type WishRow = {
  id: string;
  buyerId: string | null;
  buyerName: string;
  // The buyer gave up: their wishes match nothing.
  buyerLost: boolean;
  active: boolean;
  dealType: DealType;
  // Empty means any type.
  propertyTypes: readonly string[];
  // Empty means nothing matches yet: the UI saves a Wish before its areas.
  areaIds: readonly string[];
  budgetMin: Amount;
  budgetMax: Amount;
  paymentMode: PaymentMode;
  downPaymentMax: Amount;
  installmentYearsMin: number | null;
};

export type OfferRow = {
  kind: 'listing' | 'sighting';
  id: string;
  name: string;
  // An AVAILABLE listing, or a sighting seen within SIGHTING_DAYS.
  live: boolean;
  dealType: DealType;
  // The listing owner or the sighting poster: a buyer never matches their own offer.
  personId: string | null;
  // From the offer's Property; null when it has none.
  propertyType: string | null;
  areaId: string | null;
  // The whole price in EGP (a month's rent for RENT), null when unknown.
  total: Amount;
  // Listings only: the down payment as a share of the price (Twenty stores the listing's percentage field as
  // 0.2 for 20%). A value means installments are offered.
  downPaymentShare: number | null;
  installmentYears: number | null;
};

// A sighting's price as a whole price: PER_M2 and PER_QIRAT need the property's size.
export const sightingTotal = (price: Amount, unit: PriceUnit, sizeM2: number | null): Amount => {
  if (price === FOREIGN) return FOREIGN;
  if (price === null || price <= 0) return null;
  switch (unit) {
    case 'TOTAL':
      return price;
    case 'PER_M2':
      return sizeM2 && sizeM2 > 0 ? price * sizeM2 : null;
    case 'PER_QIRAT':
      return sizeM2 && sizeM2 > 0 ? (price / QIRAT_M2) * sizeM2 : null;
  }
};

// An offer priced in another currency still matches, marked so: someone has to read the post.
const priceFit = (budgetMin: number | null, budgetMax: number | null, total: Amount): Fit | null => {
  if (total === null) return 'PRICE_UNKNOWN';
  if (total === FOREIGN) return 'OTHER_CURRENCY';
  if (budgetMin !== null && total < budgetMin) return null;
  if (budgetMax === null || total <= budgetMax) return 'EXACT';
  return total <= budgetMax * (1 + OVER_BUDGET_SHARE) ? 'OVER_BUDGET' : null;
};

// An installments buyer needs a listing that offers installments on terms they can meet. A sighting carries
// no terms, so it is not checked here: the call settles it.
const paymentFits = (wish: WishRow, offer: OfferRow): boolean => {
  if (wish.dealType === 'RENT' || wish.paymentMode !== 'INSTALLMENTS' || offer.kind === 'sighting') return true;
  if (offer.downPaymentShare === null) return false;
  if (typeof wish.downPaymentMax === 'number' && typeof offer.total === 'number' && offer.total * offer.downPaymentShare > wish.downPaymentMax) return false;
  if (wish.installmentYearsMin !== null && (offer.installmentYears ?? 0) < wish.installmentYearsMin) return false;
  return true;
};

export const compareOffer = (wish: WishRow, offer: OfferRow): { fit: Fit | null; reason: string | null } => {
  if (!wish.active || wish.buyerLost || wish.buyerId === null || !offer.live) return { fit: null, reason: 'الطلب أو العرض مش نشط' };
  // A budget, or an installments buyer's down-payment cap, in another currency cannot be compared: the wish
  // matches nothing until it is in EGP.
  const { budgetMin, budgetMax } = wish;
  if (budgetMin === FOREIGN || budgetMax === FOREIGN) return { fit: null, reason: 'الميزانية بعملة تانية' };
  if (wish.paymentMode === 'INSTALLMENTS' && wish.downPaymentMax === FOREIGN) return { fit: null, reason: 'المقدّم بعملة تانية' };
  if (offer.personId !== null && offer.personId === wish.buyerId) return { fit: null, reason: 'ده عرض المشتري نفسه' };
  if (offer.dealType !== wish.dealType) return { fit: null, reason: 'نوع الصفقة مختلف' };
  if (offer.propertyType === null || offer.areaId === null) return { fit: null, reason: 'النوع أو المنطقة محتاجين تأكيد' };
  if (wish.propertyTypes.length > 0 && !wish.propertyTypes.includes(offer.propertyType)) return { fit: null, reason: 'نوع العقار مختلف' };
  if (!wish.areaIds.includes(offer.areaId)) return { fit: null, reason: 'المنطقة خارج الطلب' };
  if (!paymentFits(wish, offer)) return { fit: null, reason: 'شروط التقسيط مش مطابقة أو ناقصة' };
  const fit = priceFit(budgetMin, budgetMax, offer.total);
  const reason = fit === null ? (typeof offer.total === 'number' && budgetMin !== null && offer.total < budgetMin ? 'أقل من الحد الأدنى' : 'أعلى من الحد المسموح')
    : wish.paymentMode === 'INSTALLMENTS' && offer.kind === 'sighting' ? 'شروط التقسيط محتاجة تأكيد' : null;
  return { fit, reason };
};

export const matchFit = (wish: WishRow, offer: OfferRow): Fit | null => compareOffer(wish, offer).fit;

// One Match per (wish, offer), ever.
export const matchId = (wishId: string, offerId: string) => uid(`match.${wishId}.${offerId}`);

// A buyer and an offer, whichever wish brought them together: a buyer is offered a listing once (#65), so a
// pair that already has a Match (from any of the buyer's wishes, trashed ones included) or a Proposal gets
// no new Match.
export const pairKey = (buyerId: string, offerId: string) => `${buyerId}:${offerId}`;

export type NewMatch = {
  id: string;
  name: string;
  wishId: string;
  buyerId: string;
  listingId: string | null;
  sightingId: string | null;
  fit: Fit;
};

// Live offers that can match anything, by deal type and area: a wish looks only in its own areas' buckets,
// so planning never walks wishes x offers.
export type OfferIndex = ReadonlyMap<string, readonly OfferRow[]>;
const bucket = (dealType: DealType, areaId: string) => `${dealType}:${areaId}`;

export const indexOffers = (offers: Iterable<OfferRow>): OfferIndex => {
  const index = new Map<string, OfferRow[]>();
  for (const offer of offers) {
    if (!offer.live || offer.areaId === null || offer.propertyType === null) continue;
    const key = bucket(offer.dealType, offer.areaId);
    const rows = index.get(key);
    if (rows) rows.push(offer);
    else index.set(key, [offer]);
  }
  return index;
};

const toMatch = (id: string, wish: WishRow & { buyerId: string }, offer: OfferRow, fit: Fit): NewMatch => ({
  id,
  name: `${wish.buyerName} ← ${offer.name}`.trim(),
  wishId: wish.id,
  buyerId: wish.buyerId,
  listingId: offer.kind === 'listing' ? offer.id : null,
  sightingId: offer.kind === 'sighting' ? offer.id : null,
  fit,
});

// The Matches one wish gets from the offers in `index` and does not have yet, lazily. `taken` holds the
// buyer's pairs already matched or proposed, and grows with each Match yielded, so two wishes of one buyer
// that fit the same offer yield one Match.
function* wishMatches(wish: WishRow, index: OfferIndex, existing: ReadonlySet<string>, taken: Set<string>): Generator<NewMatch> {
  const { buyerId } = wish;
  if (buyerId === null) return;
  for (const areaId of new Set(wish.areaIds)) {
    for (const offer of index.get(bucket(wish.dealType, areaId)) ?? []) {
      const fit = matchFit(wish, offer);
      if (fit === null) continue;
      const id = matchId(wish.id, offer.id);
      const pair = pairKey(buyerId, offer.id);
      if (existing.has(id) || taken.has(pair)) continue;
      taken.add(pair);
      yield toMatch(id, { ...wish, buyerId }, offer, fit);
    }
  }
}

// One item from each source in turn until all run dry, so no source waits behind another.
export function* roundRobin<T>(sources: Iterable<Iterable<T>>): Generator<T> {
  let live = [...sources].map((source) => source[Symbol.iterator]());
  while (live.length) {
    const next: Iterator<T>[] = [];
    for (const it of live) {
      const step = it.next();
      if (!step.done) {
        yield step.value;
        next.push(it);
      }
    }
    live = next;
  }
}

// Every Match the wishes get that is not in `existing` (ids, trashed ones included) and whose pair
// (pairKey) is not in `taken` (pairs already matched or proposed), each wish against its own index, served
// round-robin by buyer and, within a buyer, by wish: a run that stops early has given every buyer a share.
// A wish listed twice counts once. Each iteration starts from `taken` afresh.
export const planMatches = (
  wishes: Iterable<readonly [WishRow, OfferIndex]>,
  existing: ReadonlySet<string> = new Set(),
  taken: ReadonlySet<string> = new Set(),
): Iterable<NewMatch> => {
  const byBuyer = new Map<string, Map<string, readonly [WishRow, OfferIndex]>>();
  for (const [wish, index] of wishes) {
    if (wish.buyerId === null) continue;
    const own = byBuyer.get(wish.buyerId) ?? new Map<string, readonly [WishRow, OfferIndex]>();
    if (!own.has(wish.id)) own.set(wish.id, [wish, index]);
    byBuyer.set(wish.buyerId, own);
  }
  return {
    [Symbol.iterator]: () => {
      const seen = new Set(taken);
      return roundRobin([...byBuyer.values()].map((own) => roundRobin([...own.values()].map(([wish, index]) => wishMatches(wish, index, existing, seen)))));
    },
  };
};

// Up to `n` more items of `it`.
const take = <T>(it: Iterator<T>, n: number): T[] => {
  const items: T[] = [];
  while (items.length < n) {
    const step = it.next();
    if (step.done) break;
    items.push(step.value);
  }
  return items;
};

// Creates the planned Matches `batch` at a time until they run out, `limit` are created, or the time runs
// out. Returns the Matches created and those left for a later run.
export const drainMatches = async (
  planned: Iterable<NewMatch>,
  { batch, limit, create, outOfTime }: { batch: number; limit: number; create: (rows: NewMatch[]) => Promise<number>; outOfTime: () => boolean },
): Promise<{ created: number; batches: number; deferred: number }> => {
  const missing = planned[Symbol.iterator]();
  let created = 0;
  let batches = 0;
  for (let rows = take(missing, batch); rows.length; rows = take(missing, batch)) {
    if (created >= limit || outOfTime()) {
      let deferred = rows.length;
      for (let step = missing.next(); !step.done; step = missing.next()) deferred++;
      return { created, batches, deferred };
    }
    created += await create(rows);
    batches++;
  }
  return { created, batches, deferred: 0 };
};
