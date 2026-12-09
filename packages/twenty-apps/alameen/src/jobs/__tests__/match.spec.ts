import { describe, expect, it } from 'vitest';

import { matchFit, matchId, type OfferRow, planMatches, sightingTotal, type WishRow } from 'src/jobs/match';

// An active cash-or-installments SALE wish for an apartment in area A, 1M to 2M.
const wish = (over: Partial<WishRow> = {}): WishRow => ({
  id: 'w1',
  buyerId: 'buyer',
  buyerName: 'هالة',
  buyerLost: false,
  active: true,
  dealType: 'SALE',
  propertyTypes: ['APARTMENT'],
  areaIds: ['A'],
  budgetMin: 1_000_000,
  budgetMax: 2_000_000,
  paymentMode: 'EITHER',
  downPaymentMax: null,
  installmentYearsMin: null,
  ...over,
});

// An available listing of an apartment in area A at 1.9M, cash only.
const listing = (over: Partial<OfferRow> = {}): OfferRow => ({
  kind: 'listing',
  id: 'l1',
  name: 'شقة',
  live: true,
  dealType: 'SALE',
  personId: 'owner',
  propertyType: 'APARTMENT',
  areaId: 'A',
  total: 1_900_000,
  downPaymentShare: null,
  installmentYears: null,
  ...over,
});
const sighting = (over: Partial<OfferRow> = {}): OfferRow => listing({ kind: 'sighting', id: 's1', ...over });

describe('matchFit', () => {
  it.each([
    ['a price inside the budget', wish(), listing(), 'EXACT'],
    ['a price equal to the top of the budget', wish(), listing({ total: 2_000_000 }), 'EXACT'],
    ['a price equal to the bottom of the budget', wish(), listing({ total: 1_000_000 }), 'EXACT'],
    ['a price 10% over the budget', wish(), listing({ total: 2_200_000 }), 'OVER_BUDGET'],
    ['a price just past 10% over the budget', wish(), listing({ total: 2_200_001 }), null],
    ['a price under the bottom of the budget', wish(), listing({ total: 999_999 }), null],
    ['an unknown price', wish(), listing({ total: null }), 'PRICE_UNKNOWN'],
    ['no budget at all', wish({ budgetMin: null, budgetMax: null }), listing({ total: 9_000_000 }), 'EXACT'],
    ['any type when the wish names none', wish({ propertyTypes: [] }), listing({ propertyType: 'SHOP' }), 'EXACT'],
    ['one of several types', wish({ propertyTypes: ['HOUSE', 'APARTMENT'] }), listing(), 'EXACT'],
    ['another type', wish(), listing({ propertyType: 'HOUSE' }), null],
    ['one of several areas', wish({ areaIds: ['B', 'A'] }), listing(), 'EXACT'],
    ['another area', wish(), listing({ areaId: 'B' }), null],
    ['a wish with no area yet', wish({ areaIds: [] }), listing(), null],
    ['an offer with no property', wish(), listing({ propertyType: null, areaId: null }), null],
    ['RENT against SALE', wish(), listing({ dealType: 'RENT' }), null],
    ['SALE against RENT', wish({ dealType: 'RENT', budgetMin: 3_000, budgetMax: 5_000 }), listing({ total: 4_000 }), null],
    ['RENT against RENT', wish({ dealType: 'RENT', budgetMin: 3_000, budgetMax: 5_000 }), listing({ dealType: 'RENT', total: 4_000 }), 'EXACT'],
    ['a paused wish', wish({ active: false }), listing(), null],
    ['a lost buyer', wish({ buyerLost: true }), listing(), null],
    ['a wish without a buyer', wish({ buyerId: null }), listing(), null],
    ['a listing that is not available', wish(), listing({ live: false }), null],
    ['a sighting too old', wish(), sighting({ live: false }), null],
    ["the buyer's own listing", wish(), listing({ personId: 'buyer' }), null],
    ['installments against a cash-only listing', wish({ paymentMode: 'INSTALLMENTS' }), listing(), null],
    ['installments against a listing that offers them', wish({ paymentMode: 'INSTALLMENTS' }), listing({ downPaymentShare: 0.2, installmentYears: 5 }), 'EXACT'],
    [
      'a down payment over the cap',
      wish({ paymentMode: 'INSTALLMENTS', downPaymentMax: 300_000 }),
      listing({ downPaymentShare: 0.2, installmentYears: 5 }),
      null,
    ],
    [
      'a down payment at the cap',
      wish({ paymentMode: 'INSTALLMENTS', downPaymentMax: 380_000 }),
      listing({ downPaymentShare: 0.2, installmentYears: 5 }),
      'EXACT',
    ],
    ['too few installment years', wish({ paymentMode: 'INSTALLMENTS', installmentYearsMin: 7 }), listing({ downPaymentShare: 0.2, installmentYears: 5 }), null],
    ['installments against a sighting, which carries no terms', wish({ paymentMode: 'INSTALLMENTS' }), sighting(), 'EXACT'],
    ['a cash buyer against an installments listing', wish({ paymentMode: 'CASH' }), listing({ downPaymentShare: 0.2, installmentYears: 5 }), 'EXACT'],
  ] as const)('%s', (_, w, offer, fit) => {
    expect(matchFit(w, offer)).toBe(fit);
  });
});

describe('sightingTotal', () => {
  it('reads a total as is', () => expect(sightingTotal(1_750_000, 'TOTAL', null)).toBe(1_750_000));
  it('multiplies a per-m² price by the size', () => expect(sightingTotal(15_000, 'PER_M2', 120)).toBe(1_800_000));
  it('turns a per-qirat price into the whole price', () => expect(sightingTotal(3_500_000, 'PER_QIRAT', 175)).toBe(3_500_000));
  it('has no total for a unit price without a size', () => {
    expect(sightingTotal(15_000, 'PER_M2', null)).toBeNull();
    expect(sightingTotal(3_500_000, 'PER_QIRAT', 0)).toBeNull();
  });
  it('reads a zero price as unknown', () => expect(sightingTotal(0, 'TOTAL', 100)).toBeNull());
});

describe('planMatches', () => {
  it('plans one match per fitting pair, naming the buyer and the offer and setting one offer side', () => {
    const planned = planMatches([
      [wish(), listing()],
      [wish(), sighting({ total: null })],
      [wish(), listing({ id: 'l2', areaId: 'B' })],
    ]);
    expect(planned).toEqual([
      { id: matchId('w1', 'l1'), name: 'هالة ← شقة', wishId: 'w1', buyerId: 'buyer', listingId: 'l1', sightingId: null, fit: 'EXACT' },
      { id: matchId('w1', 's1'), name: 'هالة ← شقة', wishId: 'w1', buyerId: 'buyer', listingId: null, sightingId: 's1', fit: 'PRICE_UNKNOWN' },
    ]);
  });
  it('plans a pair seen twice once', () => {
    expect(planMatches([[wish(), listing()], [wish(), listing()]])).toHaveLength(1);
  });
  it('gives a pair the same id on every run and different pairs different ids', () => {
    expect(matchId('w1', 'l1')).toBe(matchId('w1', 'l1'));
    expect(matchId('w1', 'l1')).not.toBe(matchId('w2', 'l1'));
  });
});
