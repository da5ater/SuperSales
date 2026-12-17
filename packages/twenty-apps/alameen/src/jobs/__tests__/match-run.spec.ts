import { describe, expect, it } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { matchFit, type NewMatch, type OfferRow } from 'src/jobs/match';
import { createMatches, type Sighting, sightingRow, type Wish, wishRow } from 'src/jobs/match-run';

const match = (id: string): NewMatch => ({ id, name: id, wishId: 'w', buyerId: 'b', listingId: id, sightingId: null, fit: 'EXACT' });

// A Twenty whose Matches already hold `taken` because another run made them, and that refuses a create that
// repeats an id, whole, with its duplicate-entry error. `tables` holds every object's ids (Matches, OpsEvents).
const twenty = (taken: string[]) => {
  const tables = new Map<string, Set<string>>([['Matches', new Set(taken)]]);
  const table = (plural: string) => tables.get(plural) ?? tables.set(plural, new Set()).get(plural)!;
  const api = {
    createMany: async (_singular: string, plural: string, data: readonly { id: string }[]) => {
      const ids = table(plural);
      if (data.some((r) => ids.has(r.id))) throw new Error('GraphQL graphql 200: [{"message":"A duplicate entry was detected"}]');
      for (const r of data) ids.add(r.id);
      return data.length;
    },
    readWhereIn: async (plural: string, _fields: string, _field: string, ids: readonly string[]) =>
      ids.filter((id) => table(plural[0].toUpperCase() + plural.slice(1)).has(id)).map((id) => ({ id })),
  };
  return { api: api as unknown as ReturnType<typeof createApi>, rows: table('Matches'), events: table('OpsEvents') };
};

describe('createMatches', () => {
  it('counts ids another run created in between as done and creates the rest', async () => {
    const { api, rows } = twenty(['m1', 'm3']);
    expect((await createMatches(api, ['m1', 'm2', 'm3', 'm4'].map(match))).created).toBe(2);
    expect([...rows].sort()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });
  it('reports each Match as one event, however often the run is repeated', async () => {
    const { api, events } = twenty(['m1']);
    await createMatches(api, ['m1', 'm2'].map(match));
    await createMatches(api, ['m1', 'm2', 'm3'].map(match));
    expect(events.size).toBe(3);
  });
  it('still creates the Matches when their events cannot be written, and counts the events it lost', async () => {
    const { api, rows } = twenty([]);
    const createMany = api.createMany;
    api.createMany = async (singular, plural, data) => {
      if (plural === 'OpsEvents') throw new Error('GraphQL graphql 500: events down');
      return createMany(singular, plural, data);
    };
    expect(await createMatches(api, ['m1', 'm2'].map(match))).toEqual({ created: 2, eventsFailed: 2 });
    expect([...rows].sort()).toEqual(['m1', 'm2']);
  });
  it('reports the Matches before making them, so a run that stops in between loses no event', async () => {
    const { api, rows, events } = twenty([]);
    const createMany = api.createMany;
    let crash = true;
    api.createMany = async (singular, plural, data) => {
      if (plural === 'Matches' && crash) throw new Error('GraphQL graphql 500: worker stopped');
      return createMany(singular, plural, data);
    };
    await expect(createMatches(api, ['m1', 'm2'].map(match))).rejects.toThrow('worker stopped');
    expect(events.size).toBe(2);
    crash = false;
    expect(await createMatches(api, ['m1', 'm2'].map(match))).toEqual({ created: 2, eventsFailed: 0 });
    expect([rows.size, events.size]).toEqual([2, 2]);
  });
  it('passes on any other error', async () => {
    const { api } = twenty([]);
    api.createMany = async () => {
      throw new Error('GraphQL graphql 500: boom');
    };
    await expect(createMatches(api, [match('m1')])).rejects.toThrow('boom');
  });
});

const egp = (amount: number | null, currencyCode = 'EGP') => ({ amountMicros: amount === null ? null : amount * 1_000_000, currencyCode });

// An installments wish in one area with no caps of its own, for a buyer whose lead carries their money (#60).
const wish = (overrides: Partial<Wish> = {}, buyerMoney: { down: number | null; years: number | null; currency?: string } = { down: null, years: null }): Wish => ({
  id: 'w',
  status: 'ACTIVE',
  dealType: 'SALE',
  propertyTypes: [],
  budgetMin: egp(null),
  budgetMax: egp(2_000_000),
  paymentMode: 'INSTALLMENTS',
  downPaymentMax: egp(null),
  installmentYearsMin: null,
  buyer: {
    id: 'b',
    buyerStage: 'QUALIFIED',
    name: { firstName: 'مشتري', lastName: 'تجربة' },
    downPaymentAffordable: egp(buyerMoney.down, buyerMoney.currency),
    installmentYearsNeeded: buyerMoney.years,
  },
  wishAreas: { edges: [{ node: { areaId: 'a' } }] },
  ...overrides,
});

// A 1M flat offered at 20% down over 5 years.
const listing: OfferRow = {
  kind: 'listing',
  id: 'l',
  name: 'l',
  live: true,
  dealType: 'SALE',
  personId: 'owner',
  propertyType: 'APARTMENT',
  areaId: 'a',
  total: 1_000_000,
  downPaymentShare: 0.2,
  installmentYears: 5,
};

describe('wishRow, with the buyer money on the lead', () => {
  it("takes the buyer's down payment and installment years when the wish leaves them empty", () => {
    expect(wishRow(wish({}, { down: 150_000, years: 7 }))).toMatchObject({ downPaymentMax: 150_000, installmentYearsMin: 7 });
  });
  it("keeps the wish's own caps over the buyer's", () => {
    const row = wishRow(wish({ downPaymentMax: egp(300_000), installmentYearsMin: 3 }, { down: 150_000, years: 7 }));
    expect(row).toMatchObject({ downPaymentMax: 300_000, installmentYearsMin: 3 });
  });
  it('leaves both empty when neither the wish nor the buyer has them, or the wish has no buyer', () => {
    expect(wishRow(wish())).toMatchObject({ downPaymentMax: null, installmentYearsMin: null });
    expect(wishRow(wish({ buyer: null }))).toMatchObject({ downPaymentMax: null, installmentYearsMin: null });
  });
  it("matches a listing only when its down payment and years fit the buyer's money", () => {
    expect(matchFit(wishRow(wish({}, { down: 200_000, years: 5 })), listing)).toBe('EXACT');
    expect(matchFit(wishRow(wish({}, { down: 150_000, years: null })), listing)).toBeNull();
    expect(matchFit(wishRow(wish({}, { down: null, years: 7 })), listing)).toBeNull();
  });
  it("matches nothing while the buyer's down payment is in another currency, as with the wish's own", () => {
    expect(matchFit(wishRow(wish({}, { down: 10_000, years: null, currency: 'USD' })), listing)).toBeNull();
  });
});

const NOW = new Date('2026-12-17T10:00:00Z');

// A group's sighting (B15 slice 4): no Property, no poster, the post's type, area, size and price per metre.
const groupSighting = (overrides: Partial<Sighting> = {}): Sighting => ({
  id: 's',
  name: 'شقة للبيع في المنطقة',
  seenAt: '2026-12-16T10:00:00Z',
  dealType: 'SALE',
  price: egp(10_000),
  priceUnit: 'PER_M2',
  posterId: null,
  propertyType: 'APARTMENT',
  areaId: 'a',
  sizeM2: 120,
  property: null,
  ...overrides,
});

describe('sightingRow', () => {
  it('reads a group sighting\'s own type, area and size when it has no Property', () => {
    expect(sightingRow(groupSighting(), NOW)).toMatchObject({ kind: 'sighting', propertyType: 'APARTMENT', areaId: 'a', total: 1_200_000, personId: null, live: true });
  });

  it('lets each value of a linked Property win, and fills only its gaps from the sighting', () => {
    const row = sightingRow(groupSighting({ property: { propertyType: 'HOUSE', areaId: null, sizeM2: null } }), NOW);
    expect(row).toMatchObject({ propertyType: 'HOUSE', areaId: 'a', total: 1_200_000 });
    expect(sightingRow(groupSighting({ property: { propertyType: 'HOUSE', areaId: 'b', sizeM2: 200 } }), NOW)).toMatchObject({ propertyType: 'HOUSE', areaId: 'b', total: 2_000_000 });
  });
});

describe('a group sighting against a buyer\'s wish', () => {
  const cashWish = wishRow(wish({ paymentMode: 'CASH', propertyTypes: ['APARTMENT'] }));

  it('matches when the post named its type and its area', () => {
    expect(matchFit(cashWish, sightingRow(groupSighting(), NOW))).toBe('EXACT');
    expect(matchFit(cashWish, sightingRow(groupSighting({ price: egp(null) }), NOW))).toBe('PRICE_UNKNOWN');
  });

  it('matches nothing when the post named no type or no area', () => {
    expect(matchFit(cashWish, sightingRow(groupSighting({ propertyType: null }), NOW))).toBeNull();
    expect(matchFit(wishRow(wish({ paymentMode: 'CASH' })), sightingRow(groupSighting({ propertyType: null }), NOW))).toBeNull();
    expect(matchFit(cashWish, sightingRow(groupSighting({ areaId: null }), NOW))).toBeNull();
  });
});
