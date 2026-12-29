import { describe, expect, it } from 'vitest';

import { egpMoney } from 'src/jobs/api';
import { callBrief } from 'src/pricing/brief';
import { readComparisons } from 'src/pricing/comparisons';
import { difference } from 'src/pricing/range';
import { type Api, type Contract, type Home, type Sources } from 'src/pricing/read';
import { NO_ACCESS } from 'src/roles/viewer';

const now = Date.parse('2026-10-15T12:00:00Z');
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
const flat: Home = {
  id: 'flat', name: 'شقة وسط البلد', propertyType: 'APARTMENT', sizeM2: 120, finishing: 'LUX',
  areaId: 'center', latitude: null, longitude: null, street: null,
};
const listing: Sources['listing'] = {
  id: 'offer', name: 'Downtown', propertyId: flat.id, dealType: 'SALE', status: 'AVAILABLE',
  listedAt: ago(20), lastConfirmedAt: ago(3), askingPrice: egpMoney(1_800_000),
};
const signed: Contract = {
  id: 'signed', name: 'Signed sale', propertyId: flat.id, listingId: listing.id, stage: 'CONTRACT_SIGNED',
  agreedAt: ago(1), askingPrice: null, soldPrice: egpMoney(1_750_000),
};
const data: Sources = {
  listing, home: flat, area: { id: 'center', name: 'Downtown' }, deals: [signed], quotes: [], originals: [], promotions: [],
};
const reference = {
  value: 14583, total: 14583 * 120, gap: 2.9, storedGap: null, queued: false, audit: null, edit: null, auditAllowed: true,
};
const brief = (changes: Partial<Sources> = {}) => callBrief({ ...data, ...changes }, reference, null, now);

describe('buyer call evidence', () => {
  it('keeps the signed amount separate from a rounded reference, then recomputes both on edit', () => {
    expect(brief()).toMatchObject({ check: 'conflict', ask: 1_800_000, signed, signedDelta: 50_000, areaDelta: 50_040 });
    expect(brief({ listing: { ...listing, askingPrice: egpMoney(1_740_000) } }))
      .toMatchObject({ ask: 1_740_000, signedDelta: -10_000, areaDelta: -9_960 });
    expect(brief({ listing: { ...listing, askingPrice: signed.soldPrice } }).signedDelta).toBe(0);
  });

  it('never upgrades a closed deal or a matching office quote to signed evidence', () => {
    const office = {
      id: 'office', source: 'OTHER_OFFICE', propertyId: flat.id, price: signed.soldPrice, priceUnit: 'TOTAL' as const,
      name: null, areaId: flat.areaId, sizeM2: 120, propertyType: flat.propertyType, locationPrecision: null, seenAt: ago(1), postUrl: null,
    };
    expect(brief({ quotes: [office], deals: [{ ...signed, stage: 'CLOSED' }] }))
      .toMatchObject({ signed: null, signedIssue: 'missing', signedDelta: null, check: 'conflict' });
    expect(brief({ deals: null })).toMatchObject({ signed: null, signedIssue: 'restricted', signedDelta: null, check: 'access' });
    for (const deals of [[signed, { ...signed, id: 'second' }], [{ ...signed, propertyId: 'other' }], [{ ...signed, listingId: 'other' }]]) {
      expect(brief({ deals })).toMatchObject({ signed: null, signedIssue: 'conflict', signedDelta: null });
    }
    expect(brief({ deals: [{ ...signed, soldPrice: null }] })).toMatchObject({ signed: null, signedIssue: 'price' });
  });

  it('only clears a current, priced, linked offer for a spoken answer', () => {
    expect(brief({ deals: [] }).check).toBeNull();
    expect(brief({ home: null }).check).toBe('property');
    expect(brief({ listing: { ...listing, status: 'RESERVED' } }).check).toBe('status');
    for (const lastConfirmedAt of [null, ago(30), ago(-1), 'invalid']) {
      expect(brief({ listing: { ...listing, lastConfirmedAt } }).check).toBe('confirmation');
    }
    for (const askingPrice of [null, egpMoney(0), { amountMicros: '1000000', currencyCode: 'USD' }]) {
      expect(brief({ listing: { ...listing, askingPrice } }))
        .toMatchObject({ check: 'price', ask: null, signedDelta: null, areaDelta: null });
    }
    expect(brief({ listing: { ...listing, dealType: 'RENT' }, deals: [] }).areaDelta).toBeNull();
  });

  it('counts only other eligible homes and measures Market 09 against the upper bound', async () => {
    const homes = Array.from({ length: 9 }, (_, i) => ({ ...flat, id: 'home' + i }));
    const sales = homes.map((home, i) => ({
      ...signed, id: 'sale' + i, listingId: null, propertyId: home.id, stage: 'CLOSED', agreedAt: ago(35),
      soldPrice: egpMoney(1_200_000 + 120_000 * i),
    }));
    const viewer = { ...NO_ACCESS, canRead: () => true, canReadField: () => true };
    const market = { ...data, listing: { ...listing, name: 'Market 09', askingPrice: egpMoney(2_100_000) }, deals: [] };
    const rows: Record<string, object[]> = {
      properties: [flat, ...homes], sightings: [], groupPosts: [],
      deals: sales.slice(0, 4).map((deal) => ({ ...deal, propertyId: flat.id })),
    };
    const api: Api = { async readWhereIn<T>(plural: string) { return rows[plural] as T[]; } };
    const compare = async () => callBrief(market, null, await readComparisons(api, viewer, market, now), now);
    expect((await compare()).valuation).toMatchObject({ points: [], range: null });
    rows.deals = [...sales, { ...sales[0], id: 'older', agreedAt: ago(40) }, { ...sales[1], id: 'cancelled', stage: 'FELL_THROUGH' }];
    const { ask, valuation } = await compare();
    expect(valuation?.points.map(({ id }) => id)).toEqual(sales.map(({ id }) => id));
    expect(valuation?.range).toMatchObject({ low: 1_440_000, high: 1_920_000 });
    expect(difference(ask, valuation!.range!.low, valuation!.range!.high)).toBe(180_000);
  });
});
