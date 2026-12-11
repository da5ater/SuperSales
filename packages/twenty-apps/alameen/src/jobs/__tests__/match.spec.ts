import { describe, expect, it } from 'vitest';

import {
  drainMatches,
  FOREIGN,
  indexOffers,
  matchFit,
  matchId,
  type NewMatch,
  pairKey,
  type OfferRow,
  planMatches,
  roundRobin,
  sightingTotal,
  type WishRow,
} from 'src/jobs/match';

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
    ['a price in another currency, flagged', wish(), listing({ total: FOREIGN }), 'OTHER_CURRENCY'],
    ['a top budget in another currency', wish({ budgetMax: FOREIGN }), listing(), null],
    ['a bottom budget in another currency', wish({ budgetMin: FOREIGN, budgetMax: null }), listing(), null],
    ['another currency on both sides', wish({ budgetMax: FOREIGN }), listing({ total: FOREIGN }), null],
    [
      "an installments buyer's down-payment cap in another currency",
      wish({ paymentMode: 'INSTALLMENTS', downPaymentMax: FOREIGN }),
      listing({ downPaymentShare: 0.2, installmentYears: 5 }),
      null,
    ],
    ["a cash buyer's unused down-payment cap in another currency", wish({ paymentMode: 'CASH', downPaymentMax: FOREIGN }), listing(), 'EXACT'],
  ] as const)('%s', (_, w, offer, fit) => {
    expect(matchFit(w, offer)).toBe(fit);
  });
});

describe('sightingTotal', () => {
  it('reads a total as is', () => expect(sightingTotal(1_750_000, 'TOTAL', null)).toBe(1_750_000));
  it('multiplies a per-m² price by the size', () => expect(sightingTotal(15_000, 'PER_M2', 120)).toBe(1_800_000));
  it('turns a per-qirat price into the whole price', () => {
    expect(sightingTotal(3_500_000, 'PER_QIRAT', 175)).toBe(3_500_000);
    // 2,625,000 a qirat on the sample flat's 120 m² is 1.8M, inside a 1M to 2M budget.
    expect(sightingTotal(2_625_000, 'PER_QIRAT', 120)).toBe(1_800_000);
    expect(matchFit(wish(), sighting({ total: sightingTotal(2_625_000, 'PER_QIRAT', 120) }))).toBe('EXACT');
  });
  it('keeps a price in another currency apart from an unknown one', () => expect(sightingTotal(FOREIGN, 'PER_M2', 120)).toBe(FOREIGN));
  it('has no total for a unit price without a size', () => {
    expect(sightingTotal(15_000, 'PER_M2', null)).toBeNull();
    expect(sightingTotal(3_500_000, 'PER_QIRAT', 0)).toBeNull();
  });
  it('reads a zero price as unknown', () => expect(sightingTotal(0, 'TOTAL', 100)).toBeNull());
});

// Buyer b<i> with wish w<i> in area A; `n` listings in area A, all fitting.
const wishes = (buyers: number) => Array.from({ length: buyers }, (_, i) => wish({ id: `w${i}`, buyerId: `b${i}`, buyerName: `b${i}` }));
const listings = (n: number) => Array.from({ length: n }, (_, i) => listing({ id: `l${i}`, name: `l${i}` }));
const against = (ws: WishRow[], offers: OfferRow[]) => {
  const index = indexOffers(offers);
  return ws.map((w) => [w, index] as const);
};

describe('planMatches', () => {
  it('plans one match per fitting pair, naming the buyer and the offer and setting one offer side', () => {
    const planned = [...planMatches(against([wish()], [listing(), sighting({ total: null }), listing({ id: 'l2', areaId: 'B' })]))];
    expect(planned).toEqual([
      { id: matchId('w1', 'l1'), name: 'هالة ← شقة', wishId: 'w1', buyerId: 'buyer', listingId: 'l1', sightingId: null, fit: 'EXACT' },
      { id: matchId('w1', 's1'), name: 'هالة ← شقة', wishId: 'w1', buyerId: 'buyer', listingId: null, sightingId: 's1', fit: 'PRICE_UNKNOWN' },
    ]);
  });
  it('plans a wish listed twice once', () => {
    const index = indexOffers([listing()]);
    expect([...planMatches([[wish(), index], [wish(), index]])]).toHaveLength(1);
  });
  it('looks in every area of a wish, once per area', () => {
    const planned = [...planMatches(against([wish({ areaIds: ['A', 'B', 'A'] })], [listing(), listing({ id: 'l2', areaId: 'B' }), listing({ id: 'l3', areaId: 'C' })]))];
    expect(planned.map((m) => m.listingId).sort()).toEqual(['l1', 'l2']);
  });
  it('leaves out pairs that already have a Match', () => {
    const planned = [...planMatches(against([wish()], listings(3)), new Set([matchId('w1', 'l1')]))];
    expect(planned.map((m) => m.listingId)).toEqual(['l0', 'l2']);
  });
  it('serves buyers in turn, and a buyer with two wishes no more often than one with one', () => {
    const ws = [...wishes(2), wish({ id: 'w0b', buyerId: 'b0', buyerName: 'b0', areaIds: ['B'] })];
    const inB = Array.from({ length: 3 }, (_, i) => listing({ id: `b${i}`, areaId: 'B' }));
    const buyers = [...planMatches(against(ws, [...listings(3), ...inB]))].map((m) => m.buyerId);
    expect(buyers.slice(0, 4)).toEqual(['b0', 'b1', 'b0', 'b1']);
    expect(buyers).toHaveLength(9);
  });
  it('gives a buyer one Match per offer when two of their wishes fit it', () => {
    const ws = [wish(), wish({ id: 'w2', budgetMax: 3_000_000 })];
    const planned = [...planMatches(against(ws, listings(2)))];
    expect(planned.map((m) => m.listingId).sort()).toEqual(['l0', 'l1']);
    expect([...planMatches(against(ws, listings(2)))]).toHaveLength(2);
  });
  it('still matches the same offer to two different buyers', () => {
    const planned = [...planMatches(against([wish(), wish({ id: 'w2', buyerId: 'other' })], [listing()]))];
    expect(planned.map((m) => m.buyerId).sort()).toEqual(['buyer', 'other']);
  });
  it('leaves out an offer the buyer already has a Match for from another wish, or was proposed', () => {
    const taken = new Set([pairKey('buyer', 'l0'), pairKey('other', 'l1')]);
    const planned = [...planMatches(against([wish({ id: 'w2' })], listings(3)), new Set(), taken)];
    expect(planned.map((m) => m.listingId)).toEqual(['l1', 'l2']);
  });
  it('gives a pair the same id on every run and different pairs different ids', () => {
    expect(matchId('w1', 'l1')).toBe(matchId('w1', 'l1'));
    expect(matchId('w1', 'l1')).not.toBe(matchId('w2', 'l1'));
  });
});

describe('roundRobin', () => {
  it('takes one from each source in turn until all run dry', () => {
    expect([...roundRobin([[1, 2, 3], [], [10], [20, 21]])]).toEqual([1, 10, 20, 2, 21, 3]);
  });
});

describe('drainMatches', () => {
  // A backlog of 3,500 pairs over 7 buyers; each create takes one tick of a fake clock.
  const backlog = () => planMatches(against(wishes(7), listings(500)));
  const drain = async (ticks: number, limit = 5000) => {
    let clock = 0;
    const batches: NewMatch[][] = [];
    const result = await drainMatches(backlog(), {
      batch: 1000,
      limit,
      create: async (rows) => {
        batches.push(rows);
        clock++;
        return rows.length;
      },
      outOfTime: () => clock >= ticks,
    });
    return { result, batches };
  };

  it('creates the whole backlog in batches of 1,000 when time allows', async () => {
    const { result, batches } = await drain(100);
    expect(result).toEqual({ created: 3500, batches: 4, deferred: 0 });
    expect(batches.map((b) => b.length)).toEqual([1000, 1000, 1000, 500]);
    expect(new Set(batches.flat().map((m) => m.id)).size).toBe(3500);
  });
  it('stops at the time budget and reports the rest as deferred', async () => {
    const { result } = await drain(2);
    expect(result).toEqual({ created: 2000, batches: 2, deferred: 1500 });
  });
  it('stops at its limit, whatever the time allows', async () => {
    const { result } = await drain(100, 1000);
    expect(result).toEqual({ created: 1000, batches: 1, deferred: 2500 });
  });
  it('gives every buyer an even share of each batch', async () => {
    const { batches } = await drain(1);
    const perBuyer = batches[0].reduce((m, r) => m.set(r.buyerId, (m.get(r.buyerId) ?? 0) + 1), new Map<string, number>());
    expect([...perBuyer.values()].sort()).toEqual([142, 143, 143, 143, 143, 143, 143]);
  });
  it('creates nothing and defers nothing when every pair has its Match', async () => {
    const all = new Set([...backlog()].map((m) => m.id));
    const result = await drainMatches(planMatches(against(wishes(7), listings(500)), all), { batch: 1000, limit: 5000, create: async () => 1, outOfTime: () => false });
    expect(result).toEqual({ created: 0, batches: 0, deferred: 0 });
  });
});
