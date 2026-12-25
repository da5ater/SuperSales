import { describe, expect, it } from 'vitest';

import { type MediaRow } from 'src/vivia/media';
import { readiness, type ReadinessListing, type ReadinessProperty } from 'src/vivia/readiness';

const NOW = new Date('2026-12-09T09:00:00Z');
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const listing: ReadinessListing = { id: 'L', askingPrice: { amountMicros: 1_800_000_000_000 }, lastConfirmedAt: daysAgo(3) };
const property: ReadinessProperty = { propertyType: 'APARTMENT', area: { id: 'A' }, sizeM2: 120, rooms: 3, floor: 2, finishing: 'LUX', licenceStatus: 'LICENSED' };

let next = 0;
const media = (overrides: Partial<MediaRow>): MediaRow => ({
  id: `m${next++}`,
  listingId: 'L',
  visibility: 'PUBLIC',
  kind: 'PHOTO',
  stage: 'EDITED',
  shot: null,
  checksum: 'hash',
  deletedAt: null,
  file: [{ fileId: 'f' }],
  ...overrides,
});
const shots = ['LIVING_ROOM', 'KITCHEN', 'BATH', 'VIEW', 'BUILDING'];
const complete = [...shots.map((shot) => media({ shot })), media({ kind: 'VIDEO', stage: 'PUBLISHED' })];

const missing = (l = listing, p: ReadinessProperty | null = property, m: MediaRow[] = complete) => readiness(l, p, m, NOW).missing;

describe('readiness', () => {
  it('is ready with every item, and ready means nothing missing', () => {
    expect(readiness(listing, property, complete, NOW)).toEqual({ ready: true, missing: [], progress: 1 });
    expect(readiness(listing, null, [], NOW).ready).toBe(false);
  });

  it.each([
    ['AREA', { area: null }],
    ['SIZE', { sizeM2: null }],
    ['ROOMS', { rooms: null }],
    ['FLOOR', { floor: null }],
    ['FINISHING', { finishing: null }],
    ['PAPERS', { licenceStatus: null }],
  ] as const)('misses %s alone when the property lacks it', (item, change) => {
    expect(missing(listing, { ...property, ...change })).toEqual([item]);
  });

  it('counts the ground floor (0) as a floor', () => {
    expect(missing(listing, { ...property, floor: 0 })).toEqual([]);
  });

  it('requires shop details without residential rooms or interior photos', () => {
    const shop = { ...property, propertyType: 'SHOP', floor: 0, rooms: null, frontage: '  ', permittedUse: null };
    const photos = complete.map((m) => ['LIVING_ROOM', 'KITCHEN', 'BATH'].includes(m.shot ?? '') ? { ...m, shot: 'STREET' } : m);
    expect(readiness(listing, shop, photos, NOW)).toEqual({
      ready: false, missing: ['FRONTAGE', 'PERMITTED_USE'], progress: 12 / 14,
    });
    expect(missing(listing, { ...shop, frontage: '٦ متر', permittedUse: 'بقالة' }, photos)).toEqual([]);
  });

  it('requires irrigation and road access on farmland, without a floor, finishing or a building', () => {
    const plot = { ...property, propertyType: 'AGRICULTURAL_LAND', floor: null, rooms: null, finishing: null };
    const photos = complete.map((m) => m.kind === 'PHOTO' ? { ...m, shot: 'VIEW' } : m);
    expect(readiness(listing, plot, photos, NOW)).toEqual({
      ready: false, missing: ['IRRIGATION', 'ROAD_ACCESS'], progress: 9 / 11,
    });
    expect(missing(listing, { ...plot, irrigation: 'تنقيط', roadAccess: 'طريق ممهد' }, photos)).toEqual([]);
    expect(missing(listing, { ...plot, propertyType: 'APARTMENT' })).toEqual(['ROOMS', 'FLOOR', 'FINISHING']);
  });

  it.each([undefined, null, '', 'UNKNOWN', 'constructor'])('waits for a type without asking apartment questions for %s', (propertyType) => {
    const untyped = { ...property, propertyType, rooms: null, floor: null, finishing: null };
    const outside = complete.map((m) => m.kind === 'PHOTO' ? { ...m, shot: 'VIEW' } : m);
    expect(readiness(listing, untyped, outside, NOW)).toEqual({ ready: false, missing: ['PROPERTY_TYPE'], progress: 8 / 9 });
  });

  it('asks only for common details when the listing has no property', () => {
    expect(missing(listing, null)).toEqual(['PROPERTY', 'AREA', 'SIZE', 'PAPERS']);
  });

  it('misses the price when it is empty or zero', () => {
    expect(missing({ ...listing, askingPrice: null })).toEqual(['PRICE']);
    expect(missing({ ...listing, askingPrice: { amountMicros: null } })).toEqual(['PRICE']);
    expect(missing({ ...listing, askingPrice: { amountMicros: 0 } })).toEqual(['PRICE']);
  });

  it('wants five photos with the five shots: five photos missing one shot is not ready', () => {
    const fiveWithoutView = [...shots.filter((s) => s !== 'VIEW').map((shot) => media({ shot })), media({ shot: 'BEDROOM' })];
    expect(missing(listing, property, [...fiveWithoutView, media({ kind: 'VIDEO' })])).toEqual(['SHOT_VIEW']);
    expect(missing(listing, property, complete.filter((m) => m.shot !== 'KITCHEN'))).toEqual(['FIVE_PHOTOS', 'SHOT_KITCHEN']);
  });

  it.each([
    ['internal', { visibility: 'INTERNAL' }],
    ['trashed', { deletedAt: daysAgo(1) }],
    ['not hashed yet', { checksum: null }],
    ['without a file', { file: [] }],
    ['on another listing', { listingId: 'other' }],
  ] as const)('does not count a photo that is %s', (_, change) => {
    const kitchen = complete.find((m) => m.shot === 'KITCHEN')!;
    expect(missing(listing, property, complete.map((m) => (m === kitchen ? { ...m, ...change } : m)))).toEqual(['FIVE_PHOTOS', 'SHOT_KITCHEN']);
  });

  it('wants an edited or published video Vivia can send; a raw or internal one does not count', () => {
    const photos = complete.filter((m) => m.kind === 'PHOTO');
    expect(missing(listing, property, [...photos, media({ kind: 'VIDEO', stage: 'RAW' })])).toEqual(['EDITED_VIDEO']);
    expect(missing(listing, property, [...photos, media({ kind: 'VIDEO', visibility: 'INTERNAL' })])).toEqual(['EDITED_VIDEO']);
    expect(missing(listing, property, [...photos, media({ kind: 'VIDEO', stage: 'EDITED' })])).toEqual([]);
  });

  it('wants a confirmation within 30 days, the line the freshness job uses', () => {
    expect(missing({ ...listing, lastConfirmedAt: daysAgo(29) })).toEqual([]);
    expect(missing({ ...listing, lastConfirmedAt: daysAgo(30) })).toEqual(['CONFIRMED']);
    expect(missing({ ...listing, lastConfirmedAt: daysAgo(31) })).toEqual(['CONFIRMED']);
  });

  it('lists what is missing in checklist order', () => {
    const order = [
      'PROPERTY', 'AREA', 'PRICE', 'SIZE', 'PAPERS',
      'FIVE_PHOTOS', 'SHOT_VIEW', 'EDITED_VIDEO', 'CONFIRMED',
    ];
    const all = readiness({ ...listing, askingPrice: null, lastConfirmedAt: daysAgo(40) }, null, [], NOW).missing;
    expect(all).toEqual(order);
  });

  it('reports progress as the done share of the checklist: 0 all missing, half, 1 ready', () => {
    const all = readiness({ ...listing, askingPrice: null, lastConfirmedAt: daysAgo(40) }, null, [], NOW);
    expect(all.progress).toBe(0);

    const half = readiness({ ...listing, askingPrice: null }, property, [], NOW);
    expect(half.missing).toEqual(['PRICE', 'FIVE_PHOTOS', 'SHOT_LIVING_ROOM', 'SHOT_KITCHEN', 'SHOT_BATH', 'SHOT_VIEW', 'SHOT_BUILDING', 'EDITED_VIDEO']);
    expect(half.progress).toBe(0.5);

    expect(readiness(listing, property, complete, NOW).progress).toBe(1);
  });
});
