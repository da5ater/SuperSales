import { describe, expect, it } from 'vitest';

import { MAX_ROWS } from 'src/jobs/api';
import { runReadiness } from 'src/jobs/readiness-run';

const NOW = new Date('2026-12-09T09:00:00Z');

type Row = Record<string, unknown> & { id: string };

// A fake Twenty with listings, properties and media: reads filter by `id in`, `listingId in` or nothing, and
// a write of more than MAX_ROWS ids is refused, the way the real one does.
const fakeApi = (tables: Record<string, Row[]>) => {
  const writes: { ids: string[]; data: Record<string, unknown> }[] = [];
  const api = {
    readAll: async <T>(plural: string, _fields: string, filter = '{}'): Promise<T[]> => {
      const match = /\{ (\w+): \{ in: (\[.*\]) \} \}/.exec(filter);
      const rows = tables[plural];
      if (!match) return rows as unknown as T[];
      const [, field, ids] = match;
      const wanted = new Set(JSON.parse(ids) as string[]);
      return rows.filter((r) => wanted.has(r[field] as string)) as unknown as T[];
    },
    updateByValue: async <V>(
      _singular: string,
      _plural: string,
      changes: readonly { id: string; value: V }[],
      data: (value: V) => Record<string, unknown>,
    ): Promise<number> => {
      const byValue = new Map<string, string[]>();
      for (const { id, value } of changes) byValue.set(JSON.stringify(value), [...(byValue.get(JSON.stringify(value)) ?? []), id]);
      for (const [value, ids] of byValue) {
        for (let i = 0; i < ids.length; i += MAX_ROWS) {
          const chunk = ids.slice(i, i + MAX_ROWS);
          const values = data(JSON.parse(value) as V);
          writes.push({ ids: chunk, data: values });
          for (const row of tables.listings.filter((l) => chunk.includes(l.id))) Object.assign(row, values);
        }
      }
      return changes.length;
    },
  };
  return { api, writes };
};

const listings = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `L${i}`,
    askingPrice: { amountMicros: i % 3 === 0 ? null : 1_000_000 },
    lastConfirmedAt: '2026-12-01T00:00:00Z',
    propertyId: i % 2 === 0 ? 'P' : null,
    viviaReady: false,
    viviaMissing: null,
    viviaProgress: null,
  }));

describe('runReadiness', () => {
  it('writes 450 listings in updates of at most 200 ids, then nothing on a rerun', async () => {
    const tables = {
      listings: listings(450),
      properties: [{ id: 'P', propertyType: 'APARTMENT', area: { id: 'A' }, sizeM2: 100, rooms: 2, floor: 1, finishing: 'LUX', licenceStatus: 'LICENSED' }],
      medias: [],
    };
    const { api, writes } = fakeApi(tables);

    const first = await runReadiness(api, 'all', NOW);
    expect(first.written).toBe(450);
    expect(writes.every((w) => w.ids.length <= MAX_ROWS)).toBe(true);
    expect(writes.every((w) => w.data.viviaReady === false && Array.isArray(w.data.viviaMissing) && typeof w.data.viviaProgress === 'number')).toBe(true);

    writes.length = 0;
    const second = await runReadiness(api, 'all', NOW);
    expect(second.written).toBe(0);
    expect(tables.listings[0].viviaCheckedAt).toBe(NOW.toISOString());
    expect(writes).toEqual([]);
    const later = new Date(NOW.getTime() + 60000);
    expect((await runReadiness(api, ['L0'], later, true)).written).toBe(1);
    expect(tables.listings[0].viviaCheckedAt).toBe(later.toISOString());
    expect(tables.listings[1].viviaCheckedAt).toBe(NOW.toISOString());
  });

  it('fills viviaProgress on a listing whose ready and missing already agree, once', async () => {
    const tables = {
      listings: listings(1),
      properties: [{ id: 'P', propertyType: 'APARTMENT', area: { id: 'A' }, sizeM2: 100, rooms: 2, floor: 1, finishing: 'LUX', licenceStatus: 'LICENSED' }],
      medias: [],
    };
    const { api } = fakeApi(tables);
    await runReadiness(api, 'all', NOW);
    const computed = tables.listings[0].viviaProgress as number;
    tables.listings[0].viviaProgress = null;

    expect((await runReadiness(api, 'all', NOW)).written).toBe(1);
    expect(tables.listings[0].viviaProgress).toBe(computed);
    expect(computed).toBeGreaterThan(0);
    expect(computed).toBeLessThan(1);
    expect((await runReadiness(api, 'all', NOW)).written).toBe(0);
  });

  it('recomputes only the listings asked for, and counts only their own media', async () => {
    const photo = (id: string, listingId: string, shot: string) => ({
      id, listingId, visibility: 'PUBLIC', kind: 'PHOTO', stage: 'EDITED', shot, checksum: id, deletedAt: null, file: [{ fileId: id }],
    });
    const tables = {
      listings: listings(3),
      properties: [{ id: 'P', propertyType: 'APARTMENT', area: { id: 'A' }, sizeM2: 100, rooms: 2, floor: 1, finishing: 'LUX', licenceStatus: 'LICENSED' }],
      medias: [photo('k0', 'L0', 'KITCHEN'), photo('k2', 'L2', 'KITCHEN'), photo('b2', 'L2', 'BATH')],
    };
    const { api } = fakeApi(tables);

    await runReadiness(api, ['L2'], NOW);

    expect(tables.listings[0].viviaMissing).toBeNull();
    expect(tables.listings[2].viviaMissing).toEqual(['FIVE_PHOTOS', 'SHOT_LIVING_ROOM', 'SHOT_VIEW', 'SHOT_BUILDING', 'EDITED_VIDEO']);
  });

  it('leaves the newer result when a run that read earlier writes last', async () => {
    const photo = (id: string, shot: string) => ({
      id, listingId: 'L1', visibility: 'PUBLIC', kind: 'PHOTO', stage: 'EDITED', shot, checksum: id, deletedAt: null, file: [{ fileId: id }],
    });
    const tables = {
      listings: listings(2),
      properties: [{ id: 'P', propertyType: 'APARTMENT', area: { id: 'A' }, sizeM2: 100, rooms: 2, floor: 1, finishing: 'LUX', licenceStatus: 'LICENSED' }],
      medias: [photo('k', 'KITCHEN')],
    };
    const { api } = fakeApi(tables);
    // Run A reads the media, then waits while a bath photo arrives and run B reads, computes and writes.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    const slowApi = {
      ...api,
      readAll: async <T>(plural: string, fields: string, filter?: string): Promise<T[]> => {
        const rows = await api.readAll<T>(plural, fields, filter);
        if (plural === 'medias' && !held) {
          held = true;
          await gate;
        }
        return rows;
      },
    };

    const runA = runReadiness(slowApi, ['L1'], NOW);
    await new Promise((resolve) => setTimeout(resolve, 0));
    tables.medias.push(photo('b', 'BATH'));
    await runReadiness(api, ['L1'], NOW);
    const newer = [...(tables.listings[1].viviaMissing as string[])];
    expect(newer).not.toContain('SHOT_BATH');
    release();
    await runA;

    expect(tables.listings[1].viviaMissing).toEqual(newer);
  });
});

