import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApi, MAX_ROWS } from 'src/jobs/api';

// A fake Twenty that refuses a write of more than MAX_ROWS rows, the way the real one does.
const requests: { query: string; variables: { ids?: string[]; data?: unknown } }[] = [];
beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const request = JSON.parse(init.body);
    requests.push(request);
    const rows: unknown[] = request.variables.ids ?? request.variables.data;
    if (rows.length > MAX_ROWS) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'too many records' }] }) };
    const field = /\{\s*(\w+)\(/.exec(request.query)![1];
    return { ok: true, status: 200, json: async () => ({ data: { [field]: rows.map((_, i) => ({ id: String(i) })) } }) };
  });
});
afterEach(() => vi.unstubAllGlobals());

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `row-${i}`, value: 'same' }));

describe('the jobs API writes in batches Twenty accepts', () => {
  it('updates 450 rows that share a value in three updates of at most 200', async () => {
    const api = createApi();

    expect(await api.updateByValue('Listing', 'Listings', rows(450), () => ({ status: 'UNCONFIRMED' }))).toBe(450);
    expect(requests.map((r) => r.variables.ids!.length)).toEqual([200, 200, 50]);
  });

  it('creates 250 rows in two creates of at most 200', async () => {
    const api = createApi();

    expect(await api.createMany('Task', 'Tasks', rows(250))).toBe(250);
    expect(requests.map((r) => (r.variables.data as unknown[]).length)).toEqual([200, 50]);
  });

  it('writes nothing and sends nothing for no rows', async () => {
    const api = createApi();

    expect(await api.createMany('Task', 'Tasks', [])).toBe(0);
    expect(await api.updateByValue('Task', 'Tasks', [], () => ({}))).toBe(0);
    expect(requests).toEqual([]);
  });
});
