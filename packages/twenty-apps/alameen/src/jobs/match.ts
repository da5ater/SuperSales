// Which offers meet which wishes, as pure functions. The match jobs read rows, call planMatches and create
// only the Matches it returns that do not exist yet, so a rerun creates nothing (src/jobs/match-run.ts).
import { uid } from 'src/ids';
import { type DealType, type PriceUnit, QIRAT_M2 } from 'src/jobs/market';

export type Fit = 'EXACT' | 'OVER_BUDGET' | 'PRICE_UNKNOWN';
export type PaymentMode = 'CASH' | 'INSTALLMENTS' | 'EITHER';

// An offer up to this share over the budget still matches, marked فوق الميزانية (Mohamed, 2026-12-09).
export const OVER_BUDGET_SHARE = 0.1;
// A sighting older than this is no longer on the market as far as matching goes.
export const SIGHTING_DAYS = 30;

// Money arrives in EGP or as null, as everywhere in the jobs.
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
  budgetMin: number | null;
  budgetMax: number | null;
  paymentMode: PaymentMode;
  downPaymentMax: number | null;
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
  total: number | null;
  // Listings only: the down payment as a share of the price (Twenty stores the listing's percentage field as
  // 0.2 for 20%). A value means installments are offered.
  downPaymentShare: number | null;
  installmentYears: number | null;
};

// A sighting's price as a whole price: PER_M2 and PER_QIRAT need the property's size.
export const sightingTotal = (price: number | null, unit: PriceUnit, sizeM2: number | null): number | null => {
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

const priceFit = (wish: WishRow, total: number | null): Fit | null => {
  if (total === null) return 'PRICE_UNKNOWN';
  if (wish.budgetMin !== null && total < wish.budgetMin) return null;
  if (wish.budgetMax === null || total <= wish.budgetMax) return 'EXACT';
  return total <= wish.budgetMax * (1 + OVER_BUDGET_SHARE) ? 'OVER_BUDGET' : null;
};

// An installments buyer needs a listing that offers installments on terms they can meet. A sighting carries
// no terms, so it is not checked here: the call settles it.
const paymentFits = (wish: WishRow, offer: OfferRow): boolean => {
  if (wish.dealType === 'RENT' || wish.paymentMode !== 'INSTALLMENTS' || offer.kind === 'sighting') return true;
  if (offer.downPaymentShare === null) return false;
  if (wish.downPaymentMax !== null && offer.total !== null && offer.total * offer.downPaymentShare > wish.downPaymentMax) return false;
  if (wish.installmentYearsMin !== null && (offer.installmentYears ?? 0) < wish.installmentYearsMin) return false;
  return true;
};

export const matchFit = (wish: WishRow, offer: OfferRow): Fit | null => {
  if (!wish.active || wish.buyerLost || wish.buyerId === null || !offer.live) return null;
  if (offer.personId !== null && offer.personId === wish.buyerId) return null;
  if (offer.dealType !== wish.dealType) return null;
  if (offer.propertyType === null || offer.areaId === null) return null;
  if (wish.propertyTypes.length > 0 && !wish.propertyTypes.includes(offer.propertyType)) return null;
  if (!wish.areaIds.includes(offer.areaId)) return null;
  if (!paymentFits(wish, offer)) return null;
  return priceFit(wish, offer.total);
};

// One Match per (wish, offer), ever.
export const matchId = (wishId: string, offerId: string) => uid(`match.${wishId}.${offerId}`);

export type NewMatch = {
  id: string;
  name: string;
  wishId: string;
  buyerId: string;
  listingId: string | null;
  sightingId: string | null;
  fit: Fit;
};

// Every pair of a wish and an offer that fits, as the Match to create. Pairs repeat when both sides changed;
// each id appears once.
export const planMatches = (pairs: Iterable<readonly [WishRow, OfferRow]>): NewMatch[] => {
  const planned = new Map<string, NewMatch>();
  for (const [wish, offer] of pairs) {
    const fit = matchFit(wish, offer);
    if (fit === null || wish.buyerId === null) continue;
    const id = matchId(wish.id, offer.id);
    planned.set(id, {
      id,
      name: `${wish.buyerName} ← ${offer.name}`.trim(),
      wishId: wish.id,
      buyerId: wish.buyerId,
      listingId: offer.kind === 'listing' ? offer.id : null,
      sightingId: offer.kind === 'sighting' ? offer.id : null,
      fit,
    });
  }
  return [...planned.values()];
};
