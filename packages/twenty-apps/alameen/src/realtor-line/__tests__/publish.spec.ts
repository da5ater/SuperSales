import { describe, expect, it } from 'vitest';

import { type DraftFacts } from 'src/realtor-line/facts';
import { draftRecordIds, publishDraft, type PublishApi } from 'src/realtor-line/publish';

const REALTOR = 'a1a00000-0000-4000-8000-0000000b1981';
const AREA = 'a1a00000-0000-4000-8000-0000000b1901';
const KNOWN = 'a1a00000-0000-4000-8000-0000000b1985';
const NOW = new Date('2026-12-16T10:00:00Z');
const areas = [{ id: AREA, name: 'المنشية (عينة)' }];
const FACTS: DraftFacts = {
  dealType: 'SALE',
  propertyType: 'APARTMENT',
  areaId: AREA,
  sizeM2: 120,
  rooms: 3,
  floor: 4,
  finishing: 'LUX',
  papers: 'LICENSED',
  price: 2_000_000,
  ownerName: 'سامي تجربة',
  ownerPhone: '+201099990085',
};
const phones = (digits: string) => ({ primaryPhoneNumber: digits, primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG', additionalPhones: [] });

type Row = Record<string, unknown> & { id: string; deletedAt?: string | null };

// A Twenty that refuses a duplicate id (trashed rows included) the way createMany does, and can crash after its nth
// create.
const twenty = (people: Row[] = []) => {
  const tables: Record<string, Row[]> = { people: [...people], properties: [], listings: [], medias: [] };
  let creates = 0;
  let crashAfter = Infinity;
  const api: PublishApi = {
    readAll: async (plural: string, _fields: string, filter = '{}') => {
      const id = filter.match(/id: \{ eq: "([\w-]+)" \}/)?.[1];
      return (tables[plural] ?? []).filter((row) => !row.deletedAt && (!id || row.id === id)) as never;
    },
    readWhereIn: async (plural: string, _fields: string, field: string, values: readonly string[]) =>
      (tables[plural] ?? []).filter((row) => values.includes(row[field] as string)) as never,
    createMany: async (_singular: string, plural: string, rows: readonly Record<string, unknown>[]) => {
      if (creates >= crashAfter) throw new Error('the function was killed');
      const table = tables[plural[0].toLowerCase() + plural.slice(1)];
      if (rows.some((row) => table.some((existing) => existing.id === row.id))) throw new Error('A duplicate entry was detected');
      table.push(...(rows as Row[]));
      creates++;
      return rows.length;
    },
    // Twenty's update with the guard publish sends: only live rows with no listing yet.
    updateByValue: async (_singular: string, plural: string, changes: readonly { id: string }[], data: (value: never) => Record<string, unknown>) => {
      const table = tables[plural[0].toLowerCase() + plural.slice(1)] ?? [];
      const hit = table.filter((row) => changes.some((change) => change.id === row.id) && !row.deletedAt && !row.listingId);
      for (const row of hit) Object.assign(row, data(true as never));
      return hit.length;
    },
  };
  return { api, tables, crashAfter: (n: number) => (crashAfter = n), heal: () => (crashAfter = Infinity) };
};

const input = { draftId: 'wamid.1', facts: FACTS, media: [], realtorId: REALTOR, areas, now: NOW };

describe('publishDraft', () => {
  it('creates the owner, the property and one listing sourced by the realtor', async () => {
    const { api, tables } = twenty();
    const ids = draftRecordIds('wamid.1');
    expect(await publishDraft(api, input)).toEqual({ live: true, listingId: ids.listing, propertyId: ids.property, ownerId: ids.owner, ownerReused: false });
    expect(tables.people).toEqual([{ id: ids.owner, name: { firstName: 'سامي', lastName: 'تجربة' }, phones: { primaryPhoneNumber: '1099990085', primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' } }]);
    expect(tables.properties[0]).toMatchObject({ id: ids.property, name: 'شقة · المنشية (عينة) · 120 م²', areaId: AREA, sizeM2: 120, rooms: 3, floor: 4, finishing: 'LUX', licenceStatus: 'LICENSED' });
    expect(tables.listings).toEqual([
      {
        id: ids.listing,
        name: 'شقة · المنشية (عينة) · 120 م²',
        propertyId: ids.property,
        ownerId: ids.owner,
        sourcedById: REALTOR,
        dealType: 'SALE',
        askingPrice: { amountMicros: 2_000_000_000_000, currencyCode: 'EGP' },
        status: 'AVAILABLE',
        listedAt: NOW.toISOString(),
        lastConfirmedAt: NOW.toISOString(),
      },
    ]);
  });

  it('links the one live person with the phone and writes none of their fields', async () => {
    const known = { id: KNOWN, name: { firstName: 'قديم', lastName: 'تجربة' }, phones: phones('01099990085'), brokerStatus: 'BROKER' };
    const { api, tables } = twenty([known]);
    expect(await publishDraft(api, input)).toMatchObject({ ownerId: KNOWN, ownerReused: true });
    expect(tables.people).toEqual([known]);
    expect(tables.listings[0].ownerId).toBe(KNOWN);
  });

  it('makes a new owner when two people share the phone, or the only one is trashed', async () => {
    const twins = twenty([
      { id: KNOWN, phones: phones('1099990085') },
      { id: 'a1a00000-0000-4000-8000-0000000b1986', phones: phones('+201099990085') },
    ]);
    expect(await publishDraft(twins.api, input)).toMatchObject({ ownerId: draftRecordIds('wamid.1').owner, ownerReused: false });
    const trashed = twenty([{ id: KNOWN, phones: phones('1099990085'), deletedAt: '2026-12-01T00:00:00Z' }]);
    expect(await publishDraft(trashed.api, input)).toMatchObject({ ownerReused: false });
  });

  // A retry after the function dies after each create converges on one of each.
  it.each([1, 2])('creates nothing twice on a retry after a crash after create %i', async (crash) => {
    const { api, tables, crashAfter, heal } = twenty();
    crashAfter(crash);
    await expect(publishDraft(api, input)).rejects.toThrow('killed');
    heal();
    expect(await publishDraft(api, input)).toMatchObject({ live: true, ownerReused: false });
    expect([tables.people.length, tables.properties.length, tables.listings.length]).toEqual([1, 1, 1]);
    // And once more after a crash before the event: still one of each.
    await publishDraft(api, input);
    expect([tables.people.length, tables.properties.length, tables.listings.length]).toEqual([1, 1, 1]);
  });

  it('reports nothing published when the draft\'s listing is in the trash', async () => {
    const { api, tables } = twenty();
    await publishDraft(api, input);
    tables.listings[0].deletedAt = '2026-12-16T11:00:00Z';
    expect(await publishDraft(api, input)).toEqual({ live: false });
    expect(tables.listings).toHaveLength(1);
  });
});
