import { describe, expect, it } from 'vitest';

import { egpMoney } from 'src/jobs/api';
import { inventoryGap, type RequestRow, type SaleRow, type StockRow } from 'src/jobs/inventory-gap';

const now = new Date('2026-12-10T22:30:00Z');
const areas = [{ id: 'a', name: 'North' }];
const property = { areaId: 'a', propertyType: 'FLAT', sizeM2: 100 };
const wish = (id: string, buyer = id, budget = 100): RequestRow => ({
  id, status: 'ACTIVE', propertyTypes: ['FLAT'], dealType: 'SALE', paymentMode: 'EITHER', moveInBy: null,
  budgetMax: egpMoney(budget), budgetMin: null, downPaymentMax: null, installmentYearsMin: null,
  buyer: { id: buyer, name: { firstName: buyer, lastName: '' }, buyerStage: 'QUALIFIED', downPaymentAffordable: null, installmentYearsNeeded: null },
  wishAreas: { edges: [{ node: { areaId: 'a' } }] },
});
const listing = (id: string, price: number, propertyId = id): StockRow => ({
  id, name: id, status: 'AVAILABLE', property, propertyId, askingPrice: egpMoney(price), ownerId: null,
  dealType: 'SALE', lastConfirmedAt: now.toISOString(), downPaymentPercent: null, installmentYears: null,
});
const compare = (wishes: RequestRow[], listings: StockRow[], gap: number | null = 1, sales: SaleRow[] = []) =>
  inventoryGap({ areas, wishes, listings, sales }, now, gap);

describe('qualified unmet demand', () => {
  it('keeps rejection evidence local to the area and deal while a match covers the whole buyer', () => {
    const request = wish('one');
    request.wishAreas.edges.push({ node: { areaId: 'b' } });
    const south = { ...listing('south', 75), property: { ...property, areaId: 'b' } };
    const sources = {
      areas: [...areas, { id: 'b', name: 'South' }], sales: [],
      wishes: [request, { ...request, id: 'rent', dealType: 'RENT' as const }],
      listings: [listing('north', 110), { ...south, status: 'UNCONFIRMED' },
        { ...listing('lease', 100), dealType: 'RENT' as const, askingPrice: null }],
    };
    const buyer = inventoryGap(sources, now, 1).buyers[0];
    expect(buyer.rejections).toEqual([
      { areaId: 'a', dealType: 'SALE', listingId: 'north', reason: 'budget' },
      { areaId: 'a', dealType: 'RENT', listingId: 'lease', reason: 'missing' },
      { areaId: 'b', dealType: 'SALE', listingId: 'south', reason: 'stale' },
    ]);
    sources.listings[1] = south;
    expect(inventoryGap(sources, now, 1).buyers).toMatchObject([{ reason: 'matched', matchIds: ['south'], rejections: [] }]);
  });

  it('counts distinct buyers, keeps the latest ask per home and recomputes one sourcing action', () => {
    const requests = [wish('first'), wish('copy', 'first'), wish('second', 'second', 95)];
    const stock = [{ ...listing('old', 85), lastConfirmedAt: '2026-12-09T12:00:00Z' }, listing('new', 101, 'old')];
    const result = compare(requests, stock);
    expect(result.homes).toMatchObject([{ listingId: 'new', asking: 101, reposts: 1 }]);
    expect(result.buyers).toMatchObject([{ reason: 'budget', wishes: [{ budget: 100 }] }, { reason: 'budget' }]);
    expect(result.recommendation).toMatchObject({ buyerIds: ['first', 'second'], areaId: 'a', propertyType: 'FLAT', budget: 95 });
    const refreshed = compare(requests, [...stock, listing('new-home', 95)]);
    expect(refreshed.buyers.map((buyer) => buyer.matchIds)).toEqual([['new-home'], ['new-home']]);
    expect(refreshed.recommendation).toBeNull();
    expect(compare(requests, stock, 0).recommendation).toBeNull();
    expect(compare(requests, stock, null).recommendation).toBeNull();
  });

  it('ignores past Cairo deadlines, inactive and unqualified wishes and flags incomplete records', () => {
    const source = wish('one');
    const result = compare([
      { ...source, moveInBy: '2026-12-10' }, { ...source, status: 'PAUSED' },
      { ...source, buyer: { ...source.buyer!, buyerStage: 'STARTED' } },
      { ...source, budgetMax: null }, { ...source, wishAreas: { edges: [] } },
      { ...wish('today'), moveInBy: '2026-12-11' },
    ], [{ ...listing('missing', 99), propertyId: null }]);
    expect(result).toMatchObject({ expired: 1, missing: 3, buyers: [{ id: 'today' }], homes: [] });
  });

  it('excludes unconfirmed, future and 30-day stock plus invalid asking prices', () => {
    const result = compare([wish('one')], [
      { ...listing('day30', 50), lastConfirmedAt: '2026-11-10T22:30:00Z' },
      { ...listing('future', 50), lastConfirmedAt: '2026-12-11T22:30:00Z' },
      { ...listing('manual', 50), status: 'UNCONFIRMED' }, { ...listing('sold', 50), status: 'SOLD' },
    ]);
    expect(result.homes.map((home) => home.stale)).toEqual([true, true, true]);
    expect(result.buyers[0].reason).toBe('stale');
    expect(compare([wish('one')], [listing('zero', 0), listing('negative', -1), listing('bad', Infinity)]).buyers[0].reason).toBe('missing');
  });

  it('checks every alternative while respecting ownership, payment terms, type and budget overlap', () => {
    const installments = { ...wish('one'), paymentMode: 'INSTALLMENTS' as const };
    const cash = { ...wish('two'), paymentMode: 'CASH' as const };
    const larger = { ...wish('three', 'three', 200), budgetMin: egpMoney(110) };
    const result = compare([installments, cash, larger, { ...wish('four'), propertyTypes: ['LAND'] }], [{ ...listing('home', 100), ownerId: 'two' }]);
    expect(result.recommendation?.buyerIds).toHaveLength(1);
    expect(result.buyers.map(({ reason }) => reason).sort()).toEqual(['below', 'none', 'terms', 'terms']);
    expect(compare([installments, wish('alt', 'one')], [listing('home', 99)]).recommendation).toBeNull();
  });

  it('keeps the latest closed agreement in the Cairo month without substituting an asking price or zero', () => {
    const sale: SaleRow = {
      id: 'signed', propertyId: 'flat', property, stage: 'CLOSED', agreedAt: '2026-11-30T22:00:00Z', soldPrice: egpMoney(70), dealType: 'SALE',
    };
    const result = compare([], [listing('flat', 88)], 1, [
      sale, { ...sale, propertyId: 'old', agreedAt: '2026-11-30T21:59:59Z' },
      { ...sale, id: 'latest', agreedAt: now.toISOString(), soldPrice: null },
      { ...sale, id: 'open', propertyId: 'open', stage: 'CONTRACT_SIGNED' },
      { ...sale, id: 'missing', propertyId: 'missing', agreedAt: null },
    ]);
    expect(result.sales).toMatchObject([{ id: 'latest', price: null }]);
    expect(result.missing).toBe(1);
    expect(compare([], [], 1, [sale]).sales[0].price).toBe(70);
  });
});
