import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApi, MAX_ROWS } from 'src/jobs/api';
import { visitKey } from 'src/trust/badge';
import { runTrust } from 'src/trust/run';

const NOW = new Date('2026-12-17T10:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

type Listing = {
  id: string;
  propertyId: string | null;
  status: string;
  dealType: string;
  lastConfirmedAt: string | null;
  visitedAt: string | null;
  visitPhoto: { fileId: string }[] | null;
  visitApprovedFor: string | null;
  trustedUntil: string | null;
  deletedAt: null;
};

// A fake Twenty behind fetch holding listings and properties. It answers the `in` filters the job sends, joins
// `property { papersCheckedAt }`, pages reads by MAX_ROWS and refuses an update of more than MAX_ROWS rows, as the
// real one does.
let listings: Map<string, Listing>;
let papers: Map<string, string | null>;
let updates: { ids: string[]; data: Record<string, unknown> }[];

const twenty = async (_url: string, init: { body: string }) => {
  const { query, variables } = JSON.parse(init.body);
  const reply = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) });
  if (/updateListings/.test(query)) {
    if (variables.ids.length > MAX_ROWS) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'too many records' }] }) };
    updates.push({ ids: variables.ids, data: variables.data });
    for (const id of variables.ids) Object.assign(listings.get(id)!, variables.data);
    return reply({ updateListings: variables.ids.map((id: string) => ({ id })) });
  }
  const [, filter] = /listings\(first: \d+, after: \$after, filter: (.*)\) \{/s.exec(query)!;
  const found = [...listings.values()].filter((row) =>
    [...filter.matchAll(/(\w+): \{ in: (\[[^\]]*\]) \}/g)].every(([, field, list]) => JSON.parse(list).includes(row[field as keyof Listing])),
  );
  const from = Number(variables.after ?? 0);
  const page = found.slice(from, from + MAX_ROWS).map((row) => ({ ...row, property: row.propertyId ? { papersCheckedAt: papers.get(row.propertyId) ?? null } : null }));
  return reply({ listings: { edges: page.map((node) => ({ node })), pageInfo: { hasNextPage: from + MAX_ROWS < found.length, endCursor: String(from + MAX_ROWS) } } });
};

beforeEach(() => {
  listings = new Map();
  papers = new Map();
  updates = [];
  vi.stubGlobal('fetch', twenty);
});
afterEach(() => vi.unstubAllGlobals());

// A listing with all three parts on a property whose papers were seen, unless `over` says otherwise.
const listing = (id: string, over: Partial<Listing> = {}) => {
  const row: Listing = {
    id,
    propertyId: 'property-1',
    status: 'AVAILABLE',
    dealType: 'SALE',
    lastConfirmedAt: ago(2),
    visitedAt: ago(5),
    visitPhoto: [{ fileId: 'photo-1' }],
    visitApprovedFor: visitKey(ago(5), [{ fileId: 'photo-1' }]),
    trustedUntil: null,
    deletedAt: null,
    ...over,
  };
  listings.set(id, row);
  return row;
};

describe('runTrust', () => {
  beforeEach(() => papers.set('property-1', ago(20)));

  it('writes the end date of a badged listing, then nothing on the next run', async () => {
    listing('L1');
    expect(await runTrust(createApi(), { listings: ['L1'] }, NOW)).toMatchObject({ read: 1, written: 1 });
    expect(listings.get('L1')!.trustedUntil).toBe(ago(2 - 30));
    expect(await runTrust(createApi(), { listings: ['L1'] }, NOW)).toMatchObject({ read: 1, written: 0 });
    expect(updates).toHaveLength(1);
  });

  it('clears the end date once a part goes, and moves it with the deal type', async () => {
    listing('L1', { trustedUntil: ago(-28) });
    listings.get('L1')!.dealType = 'RENT';
    await runTrust(createApi(), { listings: ['L1'] }, NOW);
    expect(listings.get('L1')!.trustedUntil).toBe(ago(2 - 14));
    listings.get('L1')!.status = 'RESERVED';
    await runTrust(createApi(), { listings: ['L1'] }, NOW);
    expect(listings.get('L1')!.trustedUntil).toBeNull();
  });

  it('clears the end date when the visit photo is swapped after the approval', async () => {
    listing('L1', { trustedUntil: ago(-28) });
    listings.get('L1')!.visitPhoto = [{ fileId: 'photo-2' }];
    await runTrust(createApi(), { listings: ['L1'] }, NOW);
    expect(listings.get('L1')!.trustedUntil).toBeNull();
  });

  it('recomputes every listing of a property whose papers changed, and none of another', async () => {
    papers.set('property-1', null);
    papers.set('property-2', ago(3));
    listing('A', { trustedUntil: ago(-28) });
    listing('B', { trustedUntil: ago(-28) });
    listing('other', { propertyId: 'property-2' });
    await runTrust(createApi(), { properties: ['property-1'] }, NOW);
    expect([listings.get('A')!.trustedUntil, listings.get('B')!.trustedUntil, listings.get('other')!.trustedUntil]).toEqual([null, null, null]);
  });

  it('counts a listing with no property as papers not seen', async () => {
    listing('L1', { propertyId: null, trustedUntil: ago(-28) });
    await runTrust(createApi(), 'all', NOW);
    expect(listings.get('L1')!.trustedUntil).toBeNull();
  });

  it('treats the same moment in another ISO spelling as unchanged', async () => {
    listing('L1', { trustedUntil: ago(-28).replace('.000Z', 'Z') });
    expect((await runTrust(createApi(), { listings: ['L1'] }, NOW)).written).toBe(0);
  });

  it('backfills 250 listings in updates of at most 200, then writes nothing', async () => {
    for (let i = 0; i < 250; i++) listing(`L${i}`);
    expect(await runTrust(createApi(), 'all', NOW)).toMatchObject({ read: 250, written: 250 });
    expect(updates.map((u) => u.ids.length).sort((a, b) => a - b)).toEqual([50, 200]);
    expect([...listings.values()].every((row) => row.trustedUntil === ago(2 - 30))).toBe(true);
    expect((await runTrust(createApi(), 'all', NOW)).written).toBe(0);
  });

  it('reads nothing for an empty scope', async () => {
    listing('L1');
    expect(await runTrust(createApi(), { listings: [] }, NOW)).toMatchObject({ read: 0, written: 0 });
  });
});
