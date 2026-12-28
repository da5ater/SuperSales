import { createHash } from 'node:crypto';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { type Edit, type MediaRequest, type MediaState } from 'src/marketing/media-contract';
import { approvedExport, mediaRevisions } from 'src/marketing/media-revisions';
import { movie } from 'src/posts/__tests__/mp4';
import { NO_ACCESS } from 'src/roles/viewer';

const id = '448aab7a-5444-4b69-969f-8eec7f0e5c5d';
const listing = { id: 'flat', propertyId: 'building' };
const viewer = { ...NO_ACCESS, canRead: () => true, canReadField: () => true, canUpdateField: () => true };
const clip = (seconds: number) => movie({ seconds, width: 720, height: 1280, fps: 30 });
const original = clip(12);
const edited = clip(6);
const sha256 = createHash('sha256').update(edited).digest('hex');
const edit: Edit = { shots: ['raw'], photos: ['hall', 'door'], start: 1, end: 7, cover: 1, subtitle: 'وسط البلد' };
const row = (name: string, kind = 'VIDEO', stage = 'RAW') => ({
  id: name, name, kind, stage, listingId: listing.id, visibility: 'INTERNAL',
  file: [{ fileId: name, url: 'https://private.test/' + name }],
});
const library = [row('raw'), row('door', 'PHOTO'), row('hall', 'PHOTO'), row('cut', 'VIDEO', 'EDITED')];
let card: { id: string; listingId: string; mediaRevision: number; mediaHistory?: { cuts: MediaState['cuts'] }; updatedAt: string };
const db = { readWhereIn: vi.fn(), readAll: vi.fn(), download: vi.fn(), updateByValue: vi.fn() };
const api = db as unknown as ReturnType<typeof createApi>;
const request = (body: Omit<MediaRequest, 'campaignId'> & Partial<{ revision: number; cutId: string; edit: Edit; mediaId: string; sha256: string }>) =>
  mediaRevisions(api, viewer, { campaignId: id, revision: card.mediaRevision, ...body } as MediaRequest);
const state = async () => {
  const reply = await request({ action: 'list' });
  if (!reply.ok || !('state' in reply)) throw Error('Editor cannot open campaign');
  return reply.state;
};

beforeEach(() => {
  vi.stubEnv('MEDIA_APPROVAL_KEY', 'aa'.repeat(32));
  card = { id, listingId: listing.id, mediaRevision: 1, updatedAt: '2026-12-20T12:30:00.123Z' };
  vi.resetAllMocks();
  db.readWhereIn.mockImplementation(async (plural, _fields, _field, _ids, extra) => {
    if (plural === 'marketingCampaigns') return structuredClone([card]);
    return extra.includes('AVAILABLE') ? [listing] : [];
  });
  db.readAll.mockResolvedValue(library);
  db.download.mockImplementation(async (url: string) => [url.endsWith('/raw') ? original : edited]);
  db.updateByValue.mockImplementation(async (_type, _plural, [change], data, guard) => {
    if (!guard.includes(`mediaRevision: { eq: ${card.mediaRevision} }`) || !guard.includes('updatedAt: { gte:')) return 0;
    card = { ...card, ...data(change.value) };
    return 1;
  });
});
afterEach(() => vi.unstubAllEnvs());

const first = async () => {
  expect(await request({ action: 'save', edit })).toMatchObject({ ok: true });
  expect(await request({ action: 'export', mediaId: 'cut' })).toMatchObject({ ok: true });
  return (await state()).selected!;
};

it('reimports once, revises the subtitle and cover, then restores the earlier cut without reviving its approval', async () => {
  const cutId = await first();
  expect(await request({ action: 'export', mediaId: 'cut' })).toMatchObject({ state: { revision: 3 } });
  expect(await request({ action: 'approve', cutId, sha256 })).toMatchObject({ state: { approved: cutId } });
  const preview = { action: 'preview', cutId, revision: 4 } as const;
  expect(await request(preview)).toEqual({ ok: true, preview: {
    campaignId: id, listingId: listing.id, revision: 4, cutId, exportId: 'cut', sha256, url: 'https://private.test/cut',
  } });
  const correction = { ...edit, subtitle: 'شقة وسط البلد', cover: 3, photos: ['door', 'hall'] };
  await request({ action: 'save', edit: correction });
  expect((await state()).cuts).toMatchObject([
    { ...edit, id: cutId, exportId: 'cut', sha256 },
    { ...correction, parentId: cutId, exportId: null, sha256: null },
  ]);
  expect(await request({ action: 'restore', cutId })).toMatchObject({ state: { approved: null, selected: cutId } });
  expect(await approvedExport(api, id)).toBeNull();
  await request({ action: 'approve', cutId, sha256 });
  expect(await request(preview)).toEqual({ ok: false, reason: 'unavailable' });
  expect(await approvedExport(api, id)).toMatchObject({ revision: 7, cutId, sha256 });
});

it('rejects copied raw bytes, replacing the export, spoofed metadata, and withdrawal', async () => {
  const cutId = await first();
  const approve = { action: 'approve', cutId, sha256 } as const;
  expect(await request({ ...approve, sha256: 'another export' })).toMatchObject({ ok: false });
  db.download.mockResolvedValue([edited]);
  expect(await request(approve)).toMatchObject({ ok: false });
  db.download.mockImplementation(async (url: string) => [url.endsWith('/raw') ? original : edited]);
  await request(approve);
  expect(await approvedExport(api, id)).toMatchObject({ sha256 });
  db.download.mockResolvedValueOnce([clip(5)]);
  expect(await approvedExport(api, id)).toBeNull();
  db.readWhereIn.mockResolvedValueOnce([card]).mockResolvedValueOnce([]);
  expect(await approvedExport(api, id)).toBeNull();
  card.mediaHistory!.cuts[0].subtitle = 'تغيير';
  expect(await approvedExport(api, id)).toBeNull();
});

it('denies strangers, unsupported shots, raw imports, missing approval keys and concurrent changes', async () => {
  expect(await mediaRevisions(api, NO_ACCESS, { campaignId: id, action: 'list' })).toEqual({ ok: false, reason: 'forbidden' });
  expect(db.readWhereIn).not.toHaveBeenCalled();
  db.readAll.mockResolvedValueOnce([...library, { ...row('other'), listingId: 'elsewhere' }, { ...row('post'), postId: 'draft' }]);
  expect((await state()).media.map((asset) => asset.id)).toEqual(library.map((asset) => asset.id));
  for (const bad of [{ cover: edit.end }, { start: 83, end: 91, cover: 90 }, { shots: ['cut'] }, { photos: ['raw'] }, { shots: ['raw', 'raw'] }]) {
    expect(await request({ action: 'save', edit: { ...edit, ...bad } })).toMatchObject({ ok: false });
  }
  const cutId = await first();
  expect(await request({ action: 'export', mediaId: 'raw' })).toMatchObject({ ok: false });
  expect(await request({ action: 'render', mediaId: 'cut' })).toMatchObject({ ok: false });
  expect(await request({ action: 'save', revision: 1, edit })).toEqual({ ok: false, reason: 'conflict' });
  db.updateByValue.mockResolvedValueOnce(0);
  expect(await request({ action: 'restore', cutId })).toEqual({ ok: false, reason: 'conflict' });
  vi.stubEnv('MEDIA_APPROVAL_KEY', '');
  expect(await request({ action: 'approve', cutId, sha256 })).toEqual({ ok: false, reason: 'setup' });
  expect(await approvedExport(api, id)).toBeNull();
});

it('reuses the exact export after reordering photos but requires a new approval', async () => {
  const originalId = await first();
  await request({ action: 'approve', cutId: originalId, sha256 });
  await request({ action: 'save', edit: { ...edit, photos: ['door', 'hall'] } });
  const id = (await state()).selected!;
  expect(id).not.toBe(originalId);
  expect(await request({ action: 'export', mediaId: 'cut' })).toMatchObject({
    state: { approved: null, cuts: [{ exportId: 'cut' }, { exportId: 'cut', parentId: originalId }] },
  });
  expect(await request({ action: 'approve', cutId: id, sha256 })).toMatchObject({ state: { approved: id } });
  await request({ action: 'save', edit: { ...edit, subtitle: 'تغيير' } });
  expect(await request({ action: 'export', mediaId: 'cut' })).toMatchObject({ ok: false });
});

it('withholds the preview if another operator revises the cut during the byte check', async () => {
  const cutId = await first();
  await request({ action: 'approve', cutId, sha256 });
  db.download.mockImplementationOnce(async () => {
    await request({ action: 'save', edit: { ...edit, cover: 2 } });
    return [edited];
  });
  expect(await approvedExport(api, id)).toBeNull();
});

it('checks unrelated files for raw byte reuse without requiring them to be MP4', async () => {
  db.readAll.mockResolvedValue([...library, row('other-format')]);
  db.download.mockImplementation(async (url: string) =>
    [url.endsWith('/other-format') ? Buffer.from('other format') : url.endsWith('/raw') ? original : edited]);
  const cutId = await first();
  expect(await request({ action: 'approve', cutId, sha256 })).toMatchObject({ state: { approved: cutId } });
});
