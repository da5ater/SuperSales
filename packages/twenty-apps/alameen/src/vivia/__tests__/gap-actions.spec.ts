import { describe, expect, it } from 'vitest';

import { MEDIA } from 'src/ids';
import { buildRole } from 'src/roles/build-role';
import { NO_ACCESS, toViewerAccess } from 'src/roles/viewer';
import { type Checklist } from 'src/vivia/checklist';
import { mediaOption, repairGap } from 'src/vivia/gap-actions';
import { type ReadinessItem } from 'src/vivia/readiness';

const now = new Date('2026-12-23T12:00:00Z');
const operator = { canUploadFiles: true, canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };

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
  const initialVersion = field === 'EDITED_VIDEO' ? mediaOption(media).version : now.toISOString();
  const run = (value: unknown, action = 'saveGap', prior = initialVersion, viewer: typeof NO_ACCESS = operator) =>
    repairGap(api, viewer, before, { action, propertyId: before.propertyId, field, value, prior }, now);
  return { run, media, writes, before };
}

const seatViewer = (seat: 'partner' | 'salesperson' | 'outsider') => {
  const role = buildRole(seat, { universalIdentifier: seat, label: seat, icon: '', description: '' });
  expect(role.permissionFlagUniversalIdentifiers).toEqual([]);
  const media = role.objectPermissions.find((row) => row.objectUniversalIdentifier === MEDIA.object)!;
  return toViewerAccess({
    currentUser: { currentUserWorkspace: { permissionFlags: [], objectsPermissions: [{
      ...media, objectMetadataId: 'media', restrictedFields: Object.fromEntries(role.fieldPermissions
        .filter((p) => p.objectUniversalIdentifier === MEDIA.object).map((p) => [p.fieldUniversalIdentifier, { canUpdate: false }])),
    }] } },
    objects: { edges: [{ node: { id: 'media', universalIdentifier: MEDIA.object, fieldsList: [] } }] },
  });
};

describe('checklist actions', () => {
  it.each(['partner', 'salesperson'] as const)('lets the %s review attached media without preparing upload slots', async (seat) => {
    const { run, writes, media } = fixture('EDITED_VIDEO');
    const viewer = seatViewer(seat);
    expect(await run(null, 'options', undefined, viewer)).toMatchObject({ options: { canUpload: false, items: [{ id: 'file', usable: true }] } });
    expect(await run(null, 'prepareMedia', undefined, viewer)).toEqual({ ok: false, reason: 'access' });
    media.file = [];
    expect(await run(null, 'prepareMedia', undefined, viewer)).toEqual({ ok: false, reason: 'access' });
    expect(await run(null, 'options', undefined, viewer)).toMatchObject({ options: { canUpload: false, items: [] } });
    expect(await run('file', 'saveGap', undefined, viewer)).toMatchObject({ ok: false });
    expect(writes).toEqual([]);
    media.file = [{ fileId: 'id' }];
    expect(await run('file', 'saveGap', undefined, viewer)).toBe('saved');
    expect(writes).toEqual([['Media', 'file', { visibility: 'PUBLIC' }, expect.stringContaining('visibility: { eq: INTERNAL }')]]);
  });

  it('keeps the outsider and field-restricted callers out even with an upload flag', async () => {
    const { run, writes } = fixture('EDITED_VIDEO');
    for (const viewer of [seatViewer('outsider'), { ...seatViewer('outsider'), canUploadFiles: true },
      ...[MEDIA.field.file, MEDIA.field.visibility].map((restricted) => ({ ...operator, canUpdateField: (_object: string, field: string) => field !== restricted }))]) {
      for (const action of ['options', 'prepareMedia', 'saveGap']) {
        expect(await run('file', action, undefined, viewer)).toEqual({ ok: false, reason: 'access' });
      }
    }
    expect(writes).toEqual([]);
  });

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
    expect(await run(null, 'options')).toMatchObject({ options: { canUpload: true } });
    await run(null, 'prepareMedia');
    expect(writes[0]).toMatchObject({ listingId: 'one', visibility: 'INTERNAL', kind: 'VIDEO', stage: 'EDITED' });
    expect(await run('file', 'saveGap', now.toISOString(), NO_ACCESS)).toMatchObject({ reason: 'access' });
    expect(await run('file')).toBe('saved');
    expect(writes[1]).toEqual(['Media', 'file', { visibility: 'PUBLIC' }, expect.stringContaining('listingId: { eq: "one" }')]);
  });

  it('shows only the reviewed version and refuses a replacement even within the same millisecond', async () => {
    const { media, run, writes } = fixture('EDITED_VIDEO');
    const previewUrl = 'https://office.test/files/garden.mp4';
    Object.assign(media.file[0], { url: previewUrl });
    const result = await run(null, 'options');
    expect(result).toMatchObject({ options: { items: [{ id: 'file', previewUrl }] } });
    if (result === 'saved' || !result.ok) throw new Error('Missing clip');
    const version = result.options!.items[0].version;
    media.file = [{ fileId: 'replacement' }];
    expect(await run('file', 'saveGap', version)).toMatchObject({ reason: 'changed' });
    expect(await run('file', 'options', undefined, { ...operator, canReadField: () => false })).toEqual({ ok: false, reason: 'access' });
    expect(writes).toEqual([]);
  });

  it('revokes only the selected public clip even when nothing is missing', async () => {
    const { media, before, run, writes } = fixture('EDITED_VIDEO');
    before.viviaMissing = [];
    media.visibility = 'PUBLIC';
    const prior = mediaOption(media).version;
    expect(await run('file', 'revokeMedia', prior, NO_ACCESS)).toMatchObject({ reason: 'access' });
    expect(await run('file', 'revokeMedia', 'old')).toMatchObject({ reason: 'changed' });
    expect(await run('other', 'revokeMedia', prior)).toMatchObject({ reason: 'changed' });
    expect(await run('file', 'revokeMedia', prior)).toBe('saved');
    expect(writes).toEqual([['Media', 'file', { visibility: 'INTERNAL' }, expect.stringContaining('visibility: { eq: PUBLIC }')]]);
  });

  it('matches a shot before offering a photo', async () => {
    const { run, media } = fixture('SHOT_VIEW');
    Object.assign(media, { kind: 'PHOTO', shot: 'BATH' });
    expect(await run('file')).toMatchObject({ ok: false });
    Object.assign(media, { shot: 'VIEW' });
    expect(await run('file')).toBe('saved');
  });
});
