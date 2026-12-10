import { describe, expect, it } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { type NewMatch } from 'src/jobs/match';
import { createMatches } from 'src/jobs/match-run';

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
