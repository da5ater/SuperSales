import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MATCH, SIGHTING } from 'src/ids';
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
const twenty = vi.hoisted(() => ({ reads: [] as string[], fields: [] as string[] }));
vi.mock('src/jobs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/jobs/api')>()),
  createApi: () => ({
    readAll: async (plural: string, fields: string, filter = '') => {
      twenty.reads.push(`${plural} ${filter}`);
      twenty.fields.push(fields);
      if (plural === 'listings') return [{ id: 'listing-1' }];
      if (plural === 'sightings') return [{ id: 'sighting-1' }];
      if (plural === 'matches') return [node('a', 'أحمد'), node('c', 'كريم', { status: 'DISMISSED' })];
      return [];
    },
    readWhereIn: async (plural: string, fields: string, field: string, values: readonly string[]) => {
      twenty.fields.push(fields);
      // The real readWhereIn makes no query for no values.
      if (!values.length) return [];
      twenty.reads.push(`${plural} ${field} ${values.join(',')}`);
      if (field === 'listingId') return [node('a', 'أحمد')];
      const post = { listing: null, sighting: { seenAt: new Date().toISOString() } };
      return [node('a', 'أحمد', { fit: 'OVER_BUDGET', ...post }), node('b', 'بسمة', { fit: 'PRICE_UNKNOWN', ...post })];
    },
  }),
}));

// The caller's role (#82): every right unless a test narrows it.
const role = vi.hoisted(() => ({ canRead: (_object: string): boolean => true }));
vi.mock('src/roles/viewer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/roles/viewer')>()),
  readViewerAccess: async () => ({ canRead: role.canRead, canUpdate: () => true, canReadField: () => true }),
}));

const call = (body: unknown) =>
  buyersWaiting.config.handler({ body } as Parameters<typeof buyersWaiting.config.handler>[0]) as Promise<{ ok: boolean; buyers: { id: string; name: string; fit: string }[] }>;

describe('buyers-waiting route', () => {
  beforeEach(() => {
    twenty.reads = [];
    twenty.fields = [];
    role.canRead = () => true;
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

  it('should leave out matches through a sighting for a caller who may not read sightings', async () => {
    role.canRead = (object) => object !== SIGHTING.object;
    const answer = await call({ kind: 'property', recordId: PROPERTY });
    expect(answer.buyers.map((b) => b.id)).toEqual(['a']);
    expect(twenty.reads.some((read) => read.startsWith('sightings'))).toBe(false);
  });

  it('should not select the sighting of a match for a caller who may not read sightings, since that fails the read', async () => {
    role.canRead = (object) => object !== SIGHTING.object;
    expect(await call({ kind: 'listing', recordId: LISTING })).toMatchObject({ ok: true });
    expect(twenty.fields.length).toBeGreaterThan(0);
    expect(twenty.fields.some((fields) => fields.includes('sighting'))).toBe(false);
  });

  it('should answer nothing to a caller whose role may not read matches, before reading anything', async () => {
    role.canRead = (object) => object !== MATCH.object;
    expect(await call({ kind: 'listing', recordId: LISTING })).toMatchObject({ ok: false, buyers: [] });
    expect(twenty.reads).toEqual([]);
  });

  it('should refuse a record id that is not a UUID, before reading anything', async () => {
    expect(await call({ kind: 'listing', recordId: '" } }) { id } } #' })).toMatchObject({ ok: false, buyers: [] });
    expect(await call({ kind: 'person', recordId: LISTING })).toMatchObject({ ok: false });
    expect(await call(undefined)).toMatchObject({ ok: false });
    expect(twenty.reads).toEqual([]);
  });
});
