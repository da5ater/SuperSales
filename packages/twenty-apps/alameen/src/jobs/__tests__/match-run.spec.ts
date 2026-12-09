import { describe, expect, it } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { type NewMatch } from 'src/jobs/match';
import { createMatches } from 'src/jobs/match-run';

const match = (id: string): NewMatch => ({ id, name: id, wishId: 'w', buyerId: 'b', listingId: id, sightingId: null, fit: 'EXACT' });

// A Twenty that already holds `taken` because another run made them, and refuses a create that repeats one,
// whole, with its duplicate-entry error.
const twenty = (taken: string[]) => {
  const rows = new Set(taken);
  const api = {
    createMany: async (_singular: string, _plural: string, data: readonly { id: string }[]) => {
      if (data.some((r) => rows.has(r.id))) throw new Error('GraphQL graphql 200: [{"message":"A duplicate entry was detected"}]');
      for (const r of data) rows.add(r.id);
      return data.length;
    },
    readWhereIn: async (_plural: string, _fields: string, _field: string, ids: readonly string[]) => ids.filter((id) => rows.has(id)).map((id) => ({ id })),
  };
  return { api: api as unknown as ReturnType<typeof createApi>, rows };
};

describe('createMatches', () => {
  it('counts ids another run created in between as done and creates the rest', async () => {
    const { api, rows } = twenty(['m1', 'm3']);
    expect(await createMatches(api, ['m1', 'm2', 'm3', 'm4'].map(match))).toBe(2);
    expect([...rows].sort()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });
  it('passes on any other error', async () => {
    const { api } = twenty([]);
    api.createMany = async () => {
      throw new Error('GraphQL graphql 500: boom');
    };
    await expect(createMatches(api, [match('m1')])).rejects.toThrow('boom');
  });
});
