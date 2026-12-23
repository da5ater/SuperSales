import { describe, expect, it } from 'vitest';

import { NO_ACCESS } from 'src/roles/viewer';
import { type Checklist } from 'src/vivia/checklist';
import { repairGap } from 'src/vivia/gap-actions';
import { type ReadinessItem } from 'src/vivia/readiness';

const now = new Date('2026-12-23T12:00:00Z');
const operator = { canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };

function fixture(field: ReadinessItem) {
  const before: Checklist = {
    id: 'one', updatedAt: now.toISOString(), propertyId: 'flat', limitedReplies: null, viviaCheckedAt: now.toISOString(), lastConfirmedAt: null,
    viviaReady: false, viviaMissing: [field], viviaProgress: 15 / 16, property: null, editable: [], canManageReplies: true, repliesEnabled: false,
  };
  const media = { id: 'file', listingId: 'one', name: 'clip', kind: 'VIDEO', visibility: 'INTERNAL', updatedAt: now.toISOString(),
    stage: 'EDITED', shot: null, file: [{ fileId: 'id' }], checksum: 'hash', deletedAt: null };
  const rows: Record<string, unknown[]> = {
    listings: [{ ...before, updatedAt: now.toISOString() }], properties: [{ id: 'flat', updatedAt: now.toISOString() }],
    medias: [media], areas: [{ id: 'area', name: 'وسط البلد' }],
  };
  const writes: unknown[] = [];
  const api: Parameters<typeof repairGap>[0] = {
    readAll: async <T>(table: string) => rows[table] as T[],
    updateByValue: async (type, _plural, changes, data, guard) => {
      expect(guard).toContain(`and: [{ updatedAt: { gte: "${now.toISOString()}" } }, { updatedAt: { lt: "${new Date(+now + 1).toISOString()}" } }]`);
      writes.push([type, changes[0].id, data(changes[0].value), guard]);
      return 1;
    },
    gql: async <T>(_query: string, variables?: Record<string, unknown>) => {
      writes.push(variables?.data);
      return { createMedia: { id: 'file' } } as T;
    },
  };
  const run = (value: unknown, action = 'saveGap', prior = now.toISOString(), viewer: typeof NO_ACCESS = operator) =>
    repairGap(api, viewer, before, { action, propertyId: before.propertyId, field, value, prior }, now);
  return { run, media, writes, before };
}

describe('checklist actions', () => {
  it.each([
    ['PRICE', 1500000, 'Listing', { askingPrice: { amountMicros: 1500000000000, currencyCode: 'EGP' } }],
    ['CONFIRMED', true, 'Listing', { lastConfirmedAt: now.toISOString() }],
    ['SIZE', 90, 'Property', { sizeM2: 90 }], ['AREA', 'area', 'Property', { areaId: 'area' }],
    ['PAPERS', 'LICENSED', 'Property', { licenceStatus: 'LICENSED' }], ['FINISHING', 'LUX', 'Property', { finishing: 'LUX' }],
  ] as const)('guards %s on the correct record', async (gap, value, type, patch) => {
    const { run, writes } = fixture(gap);
    expect(await run(value, 'options')).toMatchObject({ ok: true, options: { version: now.toISOString() } });
    expect(await run(value, 'saveGap', 'old')).toMatchObject({ ok: false });
    expect(await run(value)).toBe('saved');
    expect(writes).toEqual([[type, type === 'Listing' ? 'one' : 'flat', patch, expect.stringContaining('updatedAt')]]);
  });

  it('links an existing property only when the operator selects it', async () => {
    const { before, run, writes } = fixture('PROPERTY');
    before.propertyId = null;
    expect(await run('absent')).toMatchObject({ ok: false });
    expect(await run('flat')).toBe('saved');
    expect(writes).toEqual([['Listing', 'one', { propertyId: 'flat' }, expect.any(String)]]);
  });

  it.each([{ shot: 'PAPERS' }, { file: [] }, { deletedAt: 'today' }, { listingId: 'other' }, { stage: 'RAW' },
    { checksum: '' }, { visibility: 'PUBLIC' }, { kind: 'DOCUMENT' }, { updatedAt: 'later' }])('rejects changed or unsafe media %o', async (patch) => {
    const { run, media, writes } = fixture('EDITED_VIDEO');
    Object.assign(media, patch);
    expect(await run('file')).toMatchObject({ ok: false });
    expect(writes).toEqual([]);
  });

  it('creates a private file slot, then requires explicit consent for the selected edited video', async () => {
    const { run, writes } = fixture('EDITED_VIDEO');
    await run(null, 'prepareMedia');
    expect(writes[0]).toMatchObject({ listingId: 'one', visibility: 'INTERNAL', kind: 'VIDEO', stage: 'EDITED' });
    expect(await run('file', 'saveGap', now.toISOString(), NO_ACCESS)).toMatchObject({ reason: 'access' });
    expect(await run('file')).toBe('saved');
    expect(writes[1]).toEqual(['Media', 'file', { visibility: 'PUBLIC' }, expect.stringContaining('listingId: { eq: "one" }')]);
  });

  it('matches a shot before offering a photo', async () => {
    const { run, media } = fixture('SHOT_VIEW');
    Object.assign(media, { kind: 'PHOTO', shot: 'BATH' });
    expect(await run('file')).toMatchObject({ ok: false });
    Object.assign(media, { shot: 'VIEW' });
    expect(await run('file')).toBe('saved');
  });
});
