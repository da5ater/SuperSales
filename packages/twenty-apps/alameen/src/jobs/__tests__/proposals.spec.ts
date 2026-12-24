import { describe, expect, it, vi } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { pairKey } from 'src/jobs/match';
import { logProposal, type MatchState, planProposalSync, proposalName, proposalId, proposedPairs, syncProposals } from 'src/jobs/proposals';

const match = (over: Partial<MatchState> = {}): MatchState => ({
  id: 'm1',
  name: 'هالة ← شقة',
  status: 'OFFERED',
  updatedAt: '2026-12-10T09:00:00.000Z',
  buyerId: 'b',
  listingId: 'l',
  ...over,
});

describe('proposedPairs', () => {
  it('keys each proposal by buyer and listing, leaving out one missing either', () => {
    expect(proposedPairs([{ buyerId: 'b', listingId: 'l' }, { buyerId: null, listingId: 'l' }, { buyerId: 'b', listingId: null }])).toEqual(new Set([pairKey('b', 'l')]));
  });
});

describe('planProposalSync', () => {
  it('logs a match moved past new with the answer its status stands for, dated when the match last changed', () => {
    const { create, offered } = planProposalSync(
      [match(), match({ id: 'm2', listingId: 'l2', status: 'INTERESTED' }), match({ id: 'm3', listingId: 'l3', status: 'NOT_INTERESTED', name: '' })],
      new Set(),
    );
    expect(create).toEqual([
      { id: proposalId('b', 'l'), name: 'هالة ← شقة', buyerId: 'b', listingId: 'l', proposedAt: '2026-12-10T09:00:00.000Z', outcome: 'WAITING' },
      { id: proposalId('b', 'l2'), name: 'هالة ← شقة', buyerId: 'b', listingId: 'l2', proposedAt: '2026-12-10T09:00:00.000Z', outcome: 'INTERESTED' },
      { id: proposalId('b', 'l3'), name: null, buyerId: 'b', listingId: 'l3', proposedAt: '2026-12-10T09:00:00.000Z', outcome: 'NOT_INTERESTED' },
    ]);
    expect(offered).toEqual([]);
  });
  it('logs nothing for a pair already proposed, a dismissed match, a sighting match or a match missing its buyer', () => {
    const { create } = planProposalSync(
      [match(), match({ id: 'm2', listingId: 'l2', status: 'DISMISSED' }), match({ id: 'm3', listingId: null }), match({ id: 'm4', buyerId: null })],
      new Set([pairKey('b', 'l')]),
    );
    expect(create).toEqual([]);
  });
  it('logs a pair two matches share once', () => {
    expect(planProposalSync([match(), match({ id: 'm2', status: 'INTERESTED' })], new Set()).create.map((p) => p.id)).toEqual([proposalId('b', 'l')]);
  });
  it('marks a new match offered when its listing was already proposed to the buyer, and leaves other new ones', () => {
    const { create, offered } = planProposalSync([match({ status: 'NEW' }), match({ id: 'm2', listingId: 'l2', status: 'NEW' })], new Set([pairKey('b', 'l')]));
    expect(offered).toEqual(['m1']);
    expect(create).toEqual([]);
  });
  it('does not mark a new match offered by a pair it logs in the same run', () => {
    expect(planProposalSync([match(), match({ id: 'm2', status: 'NEW' })], new Set()).offered).toEqual([]);
  });
});

describe('syncProposals', () => {
  it('creates the planned proposals once, marks new matches offered guarded on still new, and returns the pairs it logged', async () => {
    const made = new Set<string>();
    const api = {
      createMany: vi.fn(async (_singular: string, _plural: string, rows: { id: string }[]) => {
        if (rows.some((r) => made.has(r.id))) throw new Error('A duplicate entry was detected');
        for (const r of rows) made.add(r.id);
        return rows.length;
      }),
      readWhereIn: vi.fn(async (_plural: string, _fields: string, _field: string, ids: string[]) => ids.filter((id) => made.has(id)).map((id) => ({ id }))),
      updateByValue: vi.fn(async (_s: string, _p: string, changes: { id: string }[]) => changes.length),
    };
    const typed = api as unknown as ReturnType<typeof createApi>;
    const matches = [match(), match({ id: 'm2', listingId: 'l2', status: 'NEW' })];

    expect(await syncProposals(typed, matches, new Set([pairKey('b', 'l2')]))).toEqual({ logged: 1, marked: 1, pairs: [pairKey('b', 'l')] });
    expect(api.updateByValue).toHaveBeenCalledWith('Match', 'Matches', [{ id: 'm2', value: true }], expect.any(Function), 'status: { eq: NEW }');
    // A rerun that does not see the first run's proposal (a person trashed it) makes no second one.
    expect((await syncProposals(typed, matches, new Set())).logged).toBe(0);
  });
});

describe('proposalName', () => {
  it('names a proposal buyer ← listing once both are known', () => {
    expect(proposalName({ firstName: 'هالة', lastName: '(عينة)' }, 'شقة')).toBe('هالة (عينة) ← شقة');
    expect(proposalName({ firstName: '', lastName: '' }, 'شقة')).toBeNull();
    expect(proposalName({ firstName: 'هالة', lastName: null }, null)).toBeNull();
  });
});

it('shares first-offer keys across different matches and the job, and separates other buyers, listings and repeats', async () => {
  const ids = new Set<string>();
  const api = {
    readAll: async () => [],
    readWhereIn: async (_plural: string, _fields: string, _field: string, keys: string[]) => keys.filter((id) => ids.has(id)).map((id) => ({ id })),
    createMany: async (_kind: string, _plural: string, [row]: { id: string }[]) => {
      if (ids.has(row.id)) throw new Error('A duplicate entry was detected');
      ids.add(row.id);
      return 1;
    },
    updateByValue: async () => 0,
  } as unknown as ReturnType<typeof createApi>;
  const listing = { id: 'm1', buyerId: 'b', listingId: 'l', name: 'flat' };
  const now = new Date();
  await Promise.all([logProposal(api, listing, now), logProposal(api, { ...listing, id: 'other' }, now), syncProposals(api, [match()], new Set())]);
  expect(ids.size).toBe(1);
  const [first] = ids;
  await Promise.all([logProposal(api, listing, now, first), logProposal(api, listing, now, first),
    logProposal(api, { ...listing, buyerId: 'b2' }, now), logProposal(api, { ...listing, listingId: 'l2' }, now)]);
  expect(ids.size).toBe(4);
});
