import { describe, expect, it } from 'vitest';

import { MAX_ROWS } from 'src/jobs/api';
import { runStageGaps } from 'src/jobs/stage-gaps-run';

type Row = Record<string, unknown> & { id: string };

// A fake Twenty with people, wishes and listings: reads filter by `<field> in [...]` or nothing, and a write of
// more than MAX_ROWS ids is refused, the way the real one does.
const fakeApi = (tables: Record<string, Row[]>) => {
  const writes: { ids: string[]; data: Record<string, unknown> }[] = [];
  const api = {
    readAll: async <T>(plural: string, _fields: string, filter = '{}'): Promise<T[]> => {
      const match = /\{ (\w+): \{ in: (\[.*\]) \} \}/.exec(filter);
      const rows = tables[plural];
      if (!match) return rows as unknown as T[];
      const [, field, ids] = match;
      const wanted = new Set(JSON.parse(ids) as string[]);
      expect(wanted.size).toBeLessThanOrEqual(MAX_ROWS);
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
          for (const row of tables.people.filter((p) => chunk.includes(p.id))) Object.assign(row, values);
        }
      }
      return changes.length;
    },
  };
  return { api, writes };
};

const person = (id: string, over: Record<string, unknown> = {}): Row => ({
  id,
  buyerStage: null,
  sellerStage: null,
  phones: { primaryPhoneNumber: '1099990001' },
  leadSource: 'FACEBOOK',
  priceWanted: null,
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
        person('buyer', { buyerStage: 'QUALIFIED', stageMissing: ['WISH'], priceWanted: { amountMicros: 1_000_000 }, moneyReadiness: 'READY' }),
        person('seller', { sellerStage: 'LISTED', stageMissing: null }),
        person('left', { stageMissing: ['PHONE'] }),
        person('untouched', { buyerStage: 'QUALIFIED', stageMissing: ['BUDGET', 'MONEY_READINESS', 'WISH'] }),
      ],
      wishes: [{ id: 'w', buyerId: 'buyer' }],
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
});
