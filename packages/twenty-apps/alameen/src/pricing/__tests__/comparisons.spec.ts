import { describe, expect, it } from 'vitest';

import { DEAL, GROUP_POST, PROPERTY } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { readComparisons } from 'src/pricing/comparisons';
import { mapTarget } from 'src/pricing/display';
import { type Api, type Contract, type Home, type Quote, type Sources } from 'src/pricing/read';
import { NO_ACCESS } from 'src/roles/viewer';

const flat: Home = {
  id: 'subject', name: 'الشقة', areaId: 'center', street: null, sizeM2: 120, propertyType: 'APARTMENT',
  finishing: 'LUX', latitude: null, longitude: null,
};
const other = { ...flat, id: 'second' };
const quote = (id: string, propertyId: string | null, extra: Partial<Quote> = {}): Quote => ({
  id, propertyId, name: id, price: egpMoney(15_000), priceUnit: 'PER_M2', seenAt: '2026-01-01',
  postUrl: null, areaId: 'center', propertyType: null, sizeM2: null, locationPrecision: null,
  source: 'OTHER_OFFICE', ...extra,
});
const signed: Contract = {
  id: 'signed', name: 'عقد', listingId: 'listing', propertyId: flat.id, stage: 'CONTRACT_SIGNED',
  agreedAt: null, askingPrice: null, soldPrice: egpMoney(1_750_000),
};
const data: Sources = {
  listing: {
    id: 'listing', propertyId: flat.id, name: null, status: 'AVAILABLE', listedAt: null, lastConfirmedAt: null,
    askingPrice: egpMoney(1_800_000), dealType: 'SALE',
  },
  home: flat, area: { id: 'center', name: 'وسط البلد' }, quotes: [], deals: [signed], originals: [], promotions: [],
};
const viewer = { ...NO_ACCESS, canRead: () => true };
const officeAds = Array.from({ length: 6 }, (_, i) => quote('office' + i, other.id));
const fixture = (ads: Quote[] = [], deals: Contract[] = [], second = other) => {
  const rows: Record<string, object[]> = {
    properties: [flat, second],
    sightings: [quote('facebook', flat.id, { source: 'FACEBOOK_GROUP' }), quote('office', flat.id), ...ads],
    deals: [signed, ...deals],
    groupPosts: [{ id: 'original', sightingId: 'facebook', text: 'بوست' }],
  };
  const api: Api = {
    async readWhereIn<T>(plural: string, _selection: string, field: string, values: readonly string[], extra = '') {
      if (plural === 'sightings' || plural === 'deals') expect(extra).toContain('dealType: { eq: SALE }');
      return rows[plural].filter((row) =>
        values.includes(Reflect.get(row, field)) && (!extra.includes('is: NULL') || !Reflect.get(row, 'propertyId'))) as T[];
    },
  };
  return api;
};

describe('comparable homes on a listing', () => {
  it('counts the signed contract once and keeps the original post with the quote', async () => {
    const result = await readComparisons(fixture(), viewer, data);
    expect(result).toMatchObject({ records: 3, subject: 3, distinct: 1, comparable: 0 });
    expect(result?.groups[0].rows[0].record).toMatchObject({ posts: [{ id: 'original' }] });
    expect(result?.groups[0].rows.every((row) => row.exclusion)).toBe(true);
  });

  it('keeps six offices together, separates contracts from ads and never counts another listing of the subject', async () => {
    const result = await readComparisons(fixture(officeAds, [
      { ...signed, id: 'relisted', listingId: 'old' },
      { ...signed, id: 'vault', listingId: null, propertyId: other.id, stage: 'CLOSED' },
    ]), viewer, data);
    expect(result).toMatchObject({ records: 11, subject: 4, distinct: 2, comparable: 1 });
    expect(result?.groups[1].rows.map(({ record }) => record.item.id)).toEqual([...officeAds.map((ad) => ad.id), 'vault']);
  });

  it('leaves an area-only match unresolved until corrected, then regroups all six without deleting them', async () => {
    const partial = quote('partial', null, { locationPrecision: 'AREA' });
    const before = await readComparisons(fixture([...officeAds, partial]), viewer, data);
    expect(before).toMatchObject({ records: 10, distinct: 2, comparable: 1 });
    expect(before?.groups[2]).toMatchObject({ home: null, included: false });
    const after = await readComparisons(fixture([...officeAds.map((ad) => ({ ...ad, propertyId: flat.id })), partial]), viewer, data);
    expect(after).toMatchObject({ records: 10, subject: 9, distinct: 1, comparable: 0 });
  });

  it.each([
    { sizeM2: null }, { sizeM2: 151 }, { finishing: null }, { finishing: 'HALF' }, { propertyType: 'LAND' },
  ])('explains why a home with %j is excluded', async (changes) => {
    const result = await readComparisons(fixture(officeAds, [], { ...other, ...changes }), viewer, data);
    expect(result).toMatchObject({ comparable: 0 });
    expect(result?.groups[1].rows[0].exclusion).toBeTruthy();
  });

  it('withholds conflicting, unpriced and fallen-through evidence', async () => {
    const result = await readComparisons(fixture([
      quote('bad', other.id, { areaId: 'different' }), quote('missing', other.id, { price: null }),
      quote('copy', other.id, { source: 'OUR_DEAL' }),
    ], [{ ...signed, id: 'void', propertyId: other.id, listingId: null, stage: 'FELL_THROUGH' }]), viewer, data);
    expect(result).toMatchObject({ records: 7, comparable: 0 });
  });

  it('distinguishes hidden records and missing geography from an empty result', async () => {
    const limited = { ...viewer, canRead: (key: string) => ![DEAL.object, GROUP_POST.object].includes(key) };
    const result = await readComparisons(fixture(), limited, { ...data, deals: null });
    expect(result).toMatchObject({ restricted: true, records: 2 });
    expect(result?.groups[0].rows[0].record).toMatchObject({ posts: null });
    expect(await readComparisons(fixture(), viewer, { ...data, home: null })).toBeNull();
    expect(await readComparisons(fixture(), { ...viewer, canRead: (key) => key === PROPERTY.object }, { ...data, deals: null }))
      .toEqual({ restricted: true, groups: [], unavailable: true });
  });

  it('keeps known subject records without inventing a neighbourhood', async () => {
    const result = await readComparisons(fixture(officeAds), viewer, { ...data, area: null, home: { ...flat, areaId: null } });
    expect(result).toMatchObject({ located: false, subject: 3, records: 3 });
  });

  it('holds a repeated post attached to two different homes for correction', async () => {
    const postUrl = { primaryLinkUrl: 'https://example.test/group/1' };
    const result = await readComparisons(fixture([
      quote('original-ad', flat.id, { postUrl }), quote('copy-ad', other.id, { postUrl }),
    ]), viewer, data);
    expect(result).toMatchObject({ records: 5, comparable: 0 });
    expect(result?.groups[1].rows[0].exclusion).toContain('رابط');
  });

  it('uses only complete real pins and never manufactures a point from an area', () => {
    expect(mapTarget({ latitude: 31.13, longitude: 30.64 }, 'دسوق')?.href).toContain('mlat=31.13&mlon=30.64');
    for (const latitude of [null, NaN, 91]) {
      expect(mapTarget({ latitude, longitude: 30.64 }, 'دسوق')?.href).toBe('https://www.openstreetmap.org/search?query=' + encodeURIComponent('دسوق'));
    }
    expect(mapTarget(null, null)).toBeNull();
  });
});
