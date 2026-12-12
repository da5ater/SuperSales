import { beforeEach, describe, expect, it, vi } from 'vitest';

import buyersWaiting from 'src/logic-functions/buyers-waiting.logic-function';

const LISTING = '11111111-1111-4111-8111-111111111111';
const PROPERTY = '22222222-2222-4222-8222-222222222222';

const node = (id: string, firstName: string, overrides: Record<string, unknown> = {}) => ({
  status: 'NEW',
  fit: 'EXACT',
  buyer: { id, buyerStage: 'QUALIFIED', name: { firstName, lastName: 'تجربة' } },
  wish: { status: 'ACTIVE' },
  listing: { status: 'AVAILABLE' },
  sighting: null,
  ...overrides,
});

// One property with a listing and a sighting; buyer a matches both, b only the sighting.
const twenty = vi.hoisted(() => ({ reads: [] as string[] }));
vi.mock('src/jobs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/jobs/api')>()),
  createApi: () => ({
    readAll: async (plural: string, _fields: string, filter = '') => {
      twenty.reads.push(`${plural} ${filter}`);
      if (plural === 'listings') return [{ id: 'listing-1' }];
      if (plural === 'sightings') return [{ id: 'sighting-1' }];
      if (plural === 'matches') return [node('a', 'أحمد'), node('c', 'كريم', { status: 'DISMISSED' })];
      return [];
    },
    readWhereIn: async (plural: string, _fields: string, field: string, values: readonly string[]) => {
      twenty.reads.push(`${plural} ${field} ${values.join(',')}`);
      if (field === 'listingId') return [node('a', 'أحمد')];
      const post = { listing: null, sighting: { seenAt: new Date().toISOString() } };
      return [node('a', 'أحمد', { fit: 'OVER_BUDGET', ...post }), node('b', 'بسمة', { fit: 'PRICE_UNKNOWN', ...post })];
    },
  }),
}));

const call = (body: unknown) =>
  buyersWaiting.config.handler({ body } as Parameters<typeof buyersWaiting.config.handler>[0]) as Promise<{ ok: boolean; buyers: { id: string; name: string; fit: string }[] }>;

describe('buyers-waiting route', () => {
  beforeEach(() => {
    twenty.reads = [];
  });

  it("should list a listing's waiting buyers from its own matches", async () => {
    const answer = await call({ kind: 'listing', recordId: LISTING });
    expect(answer).toEqual({ ok: true, buyers: [{ id: 'a', name: 'أحمد تجربة', fit: 'EXACT', status: 'NEW' }] });
    expect(twenty.reads).toEqual([`matches { listingId: { eq: "${LISTING}" } }`]);
  });

  it("should count each buyer once across a property's listings and sightings", async () => {
    const answer = await call({ kind: 'property', recordId: PROPERTY });
    expect(answer.buyers.map((b) => [b.id, b.fit])).toEqual([
      ['a', 'EXACT'],
      ['b', 'PRICE_UNKNOWN'],
    ]);
    expect(twenty.reads).toContain(`listings { propertyId: { eq: "${PROPERTY}" } }`);
    expect(twenty.reads).toContain('matches sightingId sighting-1');
  });

  it('should refuse a record id that is not a UUID, before reading anything', async () => {
    expect(await call({ kind: 'listing', recordId: '" } }) { id } } #' })).toMatchObject({ ok: false, buyers: [] });
    expect(await call({ kind: 'person', recordId: LISTING })).toMatchObject({ ok: false });
    expect(await call(undefined)).toMatchObject({ ok: false });
    expect(twenty.reads).toEqual([]);
  });
});
