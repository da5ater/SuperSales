import { describe, expect, it } from 'vitest';

import { MAX_ROWS } from 'src/jobs/api';
import { runStageGaps } from 'src/jobs/stage-gaps-run';

type Row = Record<string, unknown> & { id: string };

// A fake Twenty with people, wishes and listings: a read by `in` takes at most MAX_ROWS values, the all-people
// read applies the nightly scope (a stage set, or a stored gap), and a write of more than MAX_ROWS ids is refused,
// the way the real one does.
const fakeApi = (tables: Record<string, Row[]>) => {
  const writes: { ids: string[]; data: Record<string, unknown> }[] = [];
  const reads: { plural: string; filter: string }[] = [];
  const api = {
    readAll: async <T>(plural: string, _fields: string, filter = '{}'): Promise<T[]> => {
      reads.push({ plural, filter });
      if (plural === 'people' && filter.includes('containsAny')) {
        expect(filter).toContain('buyerStage: { is: NOT_NULL }');
        expect(filter).toContain('sellerStage: { is: NOT_NULL }');
        return tables.people.filter((p) => p.buyerStage || p.sellerStage || ((p.stageMissing as string[] | null) ?? []).length > 0) as unknown as T[];
      }
      throw new Error(`unexpected readAll ${plural} ${filter}`);
    },
    readWhereIn: async <T>(plural: string, _fields: string, field: string, values: readonly string[]): Promise<T[]> => {
      reads.push({ plural, filter: `${field} in ${values.length}` });
      expect(values.length === 0 || new Set(values).size === values.length).toBe(true);
      const wanted = new Set(values);
      return tables[plural].filter((r) => wanted.has(r[field] as string)) as unknown as T[];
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
          for (const row of tables.people.filter((p) => chunk.includes(p.id))) Object.assign(row, values);
        }
      }
      return changes.length;
    },
  };
  return { api, writes, reads };
};

const person = (id: string, over: Record<string, unknown> = {}): Row => ({
  id,
  buyerStage: null,
  sellerStage: null,
  phones: { primaryPhoneNumber: '1099990001' },
  leadSource: 'FACEBOOK',
  moneyReadiness: null,
  bookedAt: null,
  viewingMode: null,
  lostReason: null,
  stageMissing: [],
  ...over,
});

describe('runStageGaps', () => {
  it('writes 450 people in updates of at most 200 ids, then nothing on a rerun', async () => {
    const people = Array.from({ length: 450 }, (_, i) => person(`P${i}`, { buyerStage: 'QUALIFIED', stageMissing: null }));
    const { api, writes } = fakeApi({ people, wishes: [], listings: [] });

    expect((await runStageGaps(api, 'all')).written).toBe(450);
    expect(writes.every((w) => w.ids.length <= MAX_ROWS)).toBe(true);
    expect(writes[0].data).toEqual({ stageMissing: ['BUDGET', 'MONEY_READINESS', 'WISH'] });

    writes.length = 0;
    expect((await runStageGaps(api, 'all')).written).toBe(0);
    expect(writes).toEqual([]);
  });

  it('counts the wishes and owned listings of the people asked for, and clears a person on no board', async () => {
    const tables = {
      people: [
        person('buyer', { buyerStage: 'QUALIFIED', stageMissing: ['WISH'], moneyReadiness: 'READY' }),
        person('seller', { sellerStage: 'LISTED', stageMissing: null }),
        person('left', { stageMissing: ['PHONE'] }),
        person('untouched', { buyerStage: 'QUALIFIED', stageMissing: ['BUDGET', 'MONEY_READINESS', 'WISH'] }),
      ],
      wishes: [{ id: 'w', buyerId: 'buyer', status: 'ACTIVE', budgetMax: { amountMicros: 1_000_000 } }],
      listings: [{ id: 'l', ownerId: 'seller' }],
    };
    const { api } = fakeApi(tables);

    const result = await runStageGaps(api, ['buyer', 'seller', 'left']);

    expect(result.written).toBe(2);
    expect(tables.people[0].stageMissing).toEqual([]);
    expect(tables.people[1].stageMissing).toBeNull();
    expect(tables.people[2].stageMissing).toEqual([]);
    expect(tables.people[3].stageMissing).toEqual(['BUDGET', 'MONEY_READINESS', 'WISH']);
  });

  it('treats a never-set stageMissing and an empty one alike', async () => {
    const { api, writes } = fakeApi({ people: [person('a', { stageMissing: null }), person('b', { stageMissing: [] })], wishes: [], listings: [] });

    expect((await runStageGaps(api, 'all')).written).toBe(0);
    expect(writes).toEqual([]);
  });

  it('reads only people on a board or holding a stored gap, so group posters are left alone and a person who left both boards is cleared', async () => {
    const tables = {
      people: [
        person('on-board', { buyerStage: 'STARTED', stageMissing: [] }),
        person('left', { stageMissing: ['PHONE'] }),
        person('poster', { stageMissing: [] }),
        person('poster-null', { stageMissing: null }),
      ],
      wishes: [],
      listings: [],
    };
    const { api, reads } = fakeApi(tables);

    const result = await runStageGaps(api, 'all');

    expect(result.read.people).toBe(2);
    expect(result.written).toBe(1);
    expect(tables.people[1].stageMissing).toEqual([]);
    expect(reads.find((r) => r.plural === 'wishes')?.filter).toBe('buyerId in 2');
  });

  it('reads wishes and listings of 450 people with one readWhereIn each, which chunks them to 200 ids one query after the other', async () => {
    const people = Array.from({ length: 450 }, (_, i) => person(`P${i}`, { buyerStage: 'STARTED', stageMissing: [] }));
    const { api, reads } = fakeApi({ people, wishes: [], listings: [] });

    await runStageGaps(api, 'all');

    expect(reads.filter((r) => r.plural === 'wishes' || r.plural === 'listings').map((r) => r.filter)).toEqual([
      'buyerId in 450',
      'ownerId in 450',
    ]);
  });

  it('counts only an active wish with a budget for BUDGET and an open wish for WISH', async () => {
    const tables = {
      people: [person('a', { buyerStage: 'QUALIFIED', moneyReadiness: 'READY', stageMissing: [] })],
      wishes: [
        { id: 'w1', buyerId: 'a', status: 'DROPPED', budgetMax: { amountMicros: 9_000_000 } },
        { id: 'w2', buyerId: 'a', status: 'PAUSED', budgetMax: { amountMicros: 9_000_000 } },
      ],
      listings: [],
    };
    const { api } = fakeApi(tables);

    await runStageGaps(api, ['a']);

    expect(tables.people[0].stageMissing).toEqual(['BUDGET']);
  });
});
