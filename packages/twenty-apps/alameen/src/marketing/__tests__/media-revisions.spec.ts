import { createHash } from 'node:crypto';

import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { type Edit, type MediaRequest, type MediaState } from 'src/marketing/media-contract';
import { approvedExport, mediaRevisions } from 'src/marketing/media-revisions';
import { type ReleaseCalendar, type ReleaseRequest, type Slot } from 'src/marketing/release-contract';
import { releases } from 'src/marketing/releases';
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

const photoId = 'ba3c98ff-c845-4251-a3f7-7f17fa7f8c2f';
const reel: Slot = {
  channel: 'FACEBOOK_PAGE', account: 'test-page-267', copy: 'شقة وسط البلد', format: 'REEL', photoId: null, cairo: '2036-02-20T19:00',
};
const photo: Slot = { ...reel, channel: 'MANUAL', account: 'مجموعة وسط البلد', format: 'PHOTO', photoId };
const calendar = async (request: ReleaseRequest = { action: 'list', campaignId: id }) => {
  const reply = await releases(api, viewer, request);
  if (!reply.ok) throw Error(reply.reason);
  return reply.calendars[0];
};
const save = (revision: number, slot: Slot, entryId?: string) =>
  calendar({ action: 'save', campaignId: id, revision, slot, id: entryId });
const approve = ({ revision, entries }: ReleaseCalendar, index = 0) =>
  calendar({ action: 'approve', campaignId: id, revision, id: entries[index].id, version: entries[index].version });

const prepare = async () => {
  vi.stubEnv('APPLICATION_ID', 'downtown');
  vi.stubEnv('RELEASE_TEST_SINK', '');
  const flat = { ...listing, askingPrice: { amountMicros: 2400000000000, currencyCode: 'EGP' }, dealType: 'SALE',
    status: 'AVAILABLE', updatedAt: card.updatedAt, downPaymentPercent: 30, installmentYears: 3, negotiable: true };
  const media = [...library, row(photoId, 'PHOTO', 'EDITED')];
  const png = (background: string) => sharp({ create: { width: 2, height: 2, channels: 3, background } }).png().toBuffer();
  const bytes: Record<string, Buffer | Uint8Array> = {
    raw: original, cut: edited, [photoId]: await png('blue'), hall: await png('red'),
  };
  db.download.mockImplementation(async (url: string) => [bytes[new URL(url).pathname.slice(1)] ?? original]);
  db.readWhereIn.mockImplementation(async (plural, _fields, _field, ids, extra) => {
    if (plural === 'marketingCampaigns') return ids.includes(id) ? structuredClone([card]) : [];
    return extra && flat.status !== 'AVAILABLE' ? [] : [flat];
  });
  db.readAll.mockImplementation(async (plural) => plural === 'marketingCampaigns' ? structuredClone([card]) : media);
  Object.assign(card, { releaseRevision: 1 });
  await request({ action: 'save', edit: { ...edit, photos: ['hall', photoId] } });
  await request({ action: 'export', mediaId: 'cut' });
  await request({ action: 'approve', cutId: (await state()).selected!, sha256 });
  return { flat, bytes, media };
};

it('invalidates the moved Reel and manual photo on a price change, then preserves the remote cancellation after withdrawal', async () => {
  const { flat } = await prepare();
  const first = await approve(await save(1, reel));
  expect(first.entries[0]).toMatchObject({ ...reel, status: 'DISCONNECTED' });
  const week = await approve(await save(first.revision, photo), 1);
  const moved = await save(week.revision, { ...reel, cairo: '2036-02-22T19:00' }, week.entries[0].id);
  expect(moved.entries.map((entry) => entry.status)).toEqual(['STALE', 'MANUAL']);
  await expect(approve(week)).rejects.toThrow('conflict');
  const reviewed = await approve(moved);
  flat.askingPrice.amountMicros = 2600000000000;
  const changed = await calendar();
  expect(changed.terms).toContain('2600000 EGP');
  expect(changed.entries.map((entry) => entry.status)).toEqual(['STALE', 'STALE']);
  expect(changed.entries[0].version).not.toBe(reviewed.entries[0].version);
  await expect(approve({ ...reviewed, revision: changed.revision })).rejects.toThrow('conflict');
  vi.stubEnv('RELEASE_TEST_SINK', 'pending');
  const scheduled = await approve(changed);
  expect(scheduled.entries[0].status).toBe('SCHEDULED');
  await expect(approve(changed)).rejects.toThrow('conflict');
  flat.status = 'WITHDRAWN';
  const warnings = await calendar({ action: 'list', pendingOnly: true });
  expect(warnings.cancellations).toMatchObject([{ account: reel.account, cairo: '2036-02-22T19:00' }]);
  vi.stubEnv('RELEASE_TEST_SINK', 'confirmed:expired');
  const stopped = await calendar({ action: 'list' });
  expect(stopped.cancellations).toEqual(warnings.cancellations);
  expect(stopped.entries.map((entry) => entry.status)).toEqual(['STOPPED', 'STOPPED']);
  expect(stopped.entries.every((entry) => !entry.url)).toBe(true);
  await expect(approve(stopped)).rejects.toThrow('unavailable');
  vi.stubEnv('RELEASE_TEST_SINK', 'confirmed:' + stopped.cancellations[0].id);
  expect((await calendar()).cancellations).toEqual([]);
  vi.stubEnv('RELEASE_TEST_SINK', '');
  flat.status = 'AVAILABLE';
  expect((await calendar()).entries[0].status).toBe('STALE');
  expect((await calendar()).cancellations).toEqual([]);
});

it.each([false, true])('signals only persisted list changes with pendingOnly=%s', async (pendingOnly) => {
  const { flat } = await prepare();
  const approved = await approve(await save(1, photo));
  const list = () => releases(api, viewer, { action: 'list', campaignId: id, pendingOnly });
  db.updateByValue.mockClear();
  expect(await list()).toMatchObject({ ok: true, changed: false });
  flat.askingPrice.amountMicros++;
  const changed = await list();
  expect(changed).toMatchObject({ ok: true, changed: true, calendars: pendingOnly ? [] : [
    { revision: approved.revision + 1, entries: [{ status: 'STALE' }] },
  ] });
  expect(await list()).toMatchObject({ ok: true, changed: false });
  expect(db.updateByValue).toHaveBeenCalledTimes(1);
});

it('never revives approval when a raw alias or replaced file is restored', async () => {
  const { bytes, media } = await prepare();
  const scheduled = await approve(await save(1, photo));
  expect(scheduled.entries[0].status).toBe('MANUAL');
  const saved = bytes[photoId];
  bytes[photoId] = bytes.hall;
  expect((await calendar()).photos).toEqual([]);
  bytes[photoId] = saved;
  const stale = await calendar();
  expect(stale.entries[0]).toMatchObject({ status: 'STALE', url: 'https://private.test/' + photoId });
  const corrected = await approve(stale);
  bytes[photoId] = Buffer.from('ffd8ff000103', 'hex');
  await expect(approve(corrected)).rejects.toThrow('conflict');
  expect((await calendar()).entries[0].status).toBe('STALE');
  bytes.raw = edited;
  expect(await approvedExport(api, id)).toBeNull();
  bytes.raw = original;
  media[0] = { ...media[0], file: [{ fileId: 'different', url: 'https://private.test/raw' }] };
  expect(await approvedExport(api, id)).toBeNull();
});

it('protects edits and approvals from another workspace, stale writes, and inaccessible roles', async () => {
  await prepare();
  const saved = await save(1, reel);
  const approved = await approve(saved);
  vi.stubEnv('APPLICATION_ID', 'another');
  const stale = await calendar();
  expect(stale.entries[0].status).toBe('STALE');
  await expect(approve({ ...approved, revision: stale.revision })).rejects.toThrow('conflict');
  db.updateByValue.mockResolvedValueOnce(0);
  await expect(save(stale.revision, reel)).rejects.toThrow('conflict');
  db.readWhereIn.mockClear();
  for (const role of [NO_ACCESS, { ...viewer, canUpdateField: () => false }, { ...viewer, canReadField: () => false }]) {
    expect(await releases(api, role, { action: 'list', campaignId: id })).toEqual({ ok: false, reason: 'forbidden' });
  }
  expect(db.readWhereIn).not.toHaveBeenCalled();
});

it('keeps disconnected planning available while rejecting invalid Cairo times and unsupported photos', async () => {
  await prepare();
  vi.stubEnv('MEDIA_APPROVAL_KEY', '');
  const plan = await save(1, { ...reel, channel: 'TIKTOK' });
  expect(plan.entries[0]).toMatchObject({ version: '', url: null, status: 'REVIEW' });
  await expect(approve(plan)).rejects.toThrow('conflict');
  for (const slot of [photo, { ...reel, cairo: '2036-04-25T00:30' }, { ...reel, cairo: '2036-10-30T23:30' },
    { ...reel, cairo: '2036-02-31T19:00' }, { ...reel, account: '  ' }, { ...reel, cairo: '2020-01-01T00:00' }]) {
    await expect(save(plan.revision, slot)).rejects.toThrow();
  }
  const cancelled = await calendar({ campaignId: id, action: 'cancel', revision: plan.revision, id: plan.entries[0].id });
  expect(cancelled.entries).toEqual([]);
  expect(cancelled.cancellations).toEqual([]);
});

it('preserves the original reservation through rescheduling and ignores its receipt on a later cancellation', async () => {
  await prepare();
  vi.stubEnv('RELEASE_TEST_SINK', 'pending');
  const scheduled = await approve(await save(1, reel));
  const moved = await save(scheduled.revision, { ...reel, copy: 'مراجعة السعر' }, scheduled.entries[0].id);
  expect(moved.entries[0].version).toBe('');
  expect(moved.cancellations).toHaveLength(1);
  await expect(approve(moved)).rejects.toThrow('conflict');
  const old = 'confirmed:' + moved.cancellations[0].id;
  vi.stubEnv('RELEASE_TEST_SINK', old);
  const ready = await calendar();
  vi.stubEnv('RELEASE_TEST_SINK', 'pending');
  const corrected = await approve(ready);
  vi.stubEnv('RELEASE_TEST_SINK', old);
  const removed = await calendar({ action: 'cancel', campaignId: id, id: corrected.entries[0].id, revision: corrected.revision });
  expect(removed.entries).toHaveLength(0);
  expect(removed.cancellations[0].id).not.toBe(moved.cancellations[0].id);
  expect((await calendar({ action: 'list' })).cancellations).toEqual(removed.cancellations);
});

it('withholds a photo removed during a private source download', async () => {
  const { media, bytes } = await prepare();
  const saved = await save(1, photo);
  db.download.mockImplementation(async (url: string) => {
    if (url.endsWith('/hall')) media.splice(media.findIndex((asset) => asset.id === photoId), 1);
    return [bytes[new URL(url).pathname.slice(1)] ?? original];
  });
  await expect(approve(saved)).rejects.toThrow('conflict');
  expect((await calendar()).entries[0].url).toBeNull();
});

it('rejects a truncated JPEG even with a matching header', async () => {
  const { bytes } = await prepare();
  bytes[photoId] = Buffer.from('ffd8ff000101', 'hex');
  expect((await calendar()).photos).toEqual([]);
  await expect(save(1, photo)).rejects.toThrow('unavailable');
});

it('persists invalidation when another destination rejects a stale approval', async () => {
  const { bytes } = await prepare();
  const approved = await approve(await save(1, photo));
  const draft = await save(approved.revision, { ...photo, account: 'another' });
  const originalPhoto = bytes[photoId];
  bytes[photoId] = bytes.hall;
  await expect(approve(draft, 1)).rejects.toThrow('conflict');
  bytes[photoId] = originalPhoto;
  expect((await calendar()).entries[0].status).toBe('STALE');
});

it('retries a failed download without cancelling a reservation and stops on withdrawal even offline', async () => {
  const { flat } = await prepare();
  vi.stubEnv('RELEASE_TEST_SINK', 'pending');
  const scheduled = await approve(await save(1, reel));
  db.download.mockRejectedValueOnce(Error('offline'));
  const offline = await calendar();
  expect(offline.entries[0]).toMatchObject({ status: 'UNVERIFIED', url: null, version: '' });
  expect(offline.revision).toBe(scheduled.revision);
  expect((await calendar()).entries).toEqual(scheduled.entries);
  flat.status = 'WITHDRAWN';
  db.download.mockRejectedValue(Error('offline'));
  await expect(approve(scheduled)).rejects.toThrow('unavailable');
  flat.status = 'AVAILABLE';
  expect((await calendar({ action: 'list', pendingOnly: true })).cancellations).toHaveLength(1);
});

it('requires a new private source check when a raw alias arrives mid-download', async () => {
  const { media, bytes } = await prepare();
  const saved = await save(1, photo);
  db.download.mockImplementation(async (url: string) => {
    if (url.endsWith('/hall') && !bytes['new-photo']) {
      media.push(row('new-photo', 'PHOTO'));
      bytes['new-photo'] = bytes[photoId];
    }
    return [bytes[new URL(url).pathname.slice(1)] ?? original];
  });
  await expect(approve(saved)).rejects.toThrow('failed');
  expect((await calendar()).photos).toEqual([]);
});

it.each([
  ['another account', { ...reel, account: 'another-page' }],
  ['Instagram', { ...reel, channel: 'INSTAGRAM' }],
  ['another caption', { ...reel, copy: 'شقة للبيع' }],
  ['manual photo', photo],
] as const)('requires a fresh preview for %s even at the latest calendar revision', async (_, destination) => {
  await prepare();
  const original = await approve(await save(1, reel));
  const updated = await save(original.revision, destination, original.entries[0].id);
  expect(updated.entries[0].status).toBe('STALE');
  expect(updated.entries[0].version).not.toBe(original.entries[0].version);
  await expect(approve({ ...original, revision: updated.revision })).rejects.toThrow('conflict');
  expect((await approve(updated)).entries[0].status).toBe(destination.format === 'PHOTO' ? 'MANUAL' : 'DISCONNECTED');
});

it('invalidates an unchanged destination when an editor restores the same cut', async () => {
  await prepare();
  const plan = await approve(await save(1, reel));
  const cutId = (await state()).selected!;
  expect(await request({ action: 'restore', cutId })).toMatchObject({ ok: true });
  expect(await request({ action: 'approve', cutId, sha256 })).toMatchObject({ ok: true });
  const changed = await calendar();
  expect(changed.entries[0].status).toBe('STALE');
  await expect(approve({ ...plan, revision: changed.revision })).rejects.toThrow('conflict');
});

it('cancels offline without loading files and keeps the reservation visible until acknowledged', async () => {
  await prepare();
  vi.stubEnv('RELEASE_TEST_SINK', 'pending');
  const scheduled = await approve(await save(1, reel));
  const both = await approve(await save(scheduled.revision, photo), 1);
  db.download.mockClear().mockRejectedValue(Error('offline'));
  const cancelled = await calendar({ action: 'cancel', campaignId: id, revision: both.revision, id: both.entries[0].id });
  expect(db.download).not.toHaveBeenCalled();
  expect(cancelled.cancellations).toMatchObject([{ account: reel.account, cairo: reel.cairo }]);
  const offline = await calendar({ action: 'list' });
  expect(offline.cancellations).toEqual(cancelled.cancellations);
  expect(offline.entries).toMatchObject([{ id: both.entries[1].id, status: 'UNVERIFIED', url: null, version: '' }]);
  expect(offline.photos).toEqual([]);
  expect(offline.reel).toBeNull();
  await expect(approve(offline)).rejects.toThrow('failed');
  vi.stubEnv('RELEASE_TEST_SINK', 'confirmed:' + cancelled.cancellations[0].id);
  expect((await calendar()).cancellations).toHaveLength(0);
});

const recovery = async () => {
  const fixture = await prepare();
  vi.stubEnv('RELEASE_TEST_SINK', 'recovery');
  const page = await approve(await save(1, { ...reel, account: 'test-page-268' }));
  const instagram = await approve(await save(page.revision, {
    ...reel, channel: 'INSTAGRAM', account: 'test-instagram-268',
  }), 1);
  const week = await approve(await save(instagram.revision, { ...photo, channel: 'WHATSAPP_STATUS' }), 2);
  return { ...fixture, week };
};

const deliver = ({ revision, entries }: ReleaseCalendar, index: number,
  action: 'simulate' | 'retry' | 'reconcile' | 'confirm', link?: string) =>
  calendar({ action, campaignId: id, revision, id: entries[index].id, version: entries[index].version, link });

it('keeps failed and manual warnings visible while media verification is offline', async () => {
  const { week } = await recovery();
  const failed = await deliver(week, 1, 'simulate');
  db.download.mockRejectedValueOnce(Error('offline'));
  const pending = await calendar({ action: 'list', pendingOnly: true });
  expect(pending.entries).toMatchObject([
    { id: failed.entries[1].id, status: 'UNVERIFIED', lastStatus: 'FAILED', url: null, version: '' },
    { id: failed.entries[2].id, status: 'UNVERIFIED', lastStatus: 'MANUAL', url: null, version: '' },
  ]);
  expect((await calendar()).entries.map((entry) => entry.status)).toEqual(['SCHEDULED', 'FAILED', 'MANUAL']);
});

it('reconciles accepted work once and retries only a rejection, without closing a manual task', async () => {
  const { week, flat } = await recovery();
  const lost = await deliver(week, 0, 'simulate');
  const failed = await deliver(lost, 1, 'simulate');
  expect(failed.entries.map((e) => e.status)).toEqual(['UNCERTAIN', 'FAILED', 'MANUAL']);
  for (const action of ['retry', 'simulate', 'confirm'] as const) {
    await expect(deliver(failed, 0, action)).rejects.toThrow();
  }
  const found = await deliver(await calendar(), 0, 'reconcile');
  const page = found.entries[0].receipt;
  expect(page).toMatchObject({
    publisher: 'postiz-test', version: week.entries[0].version, campaignId: id, listingId: flat.id,
    channel: 'FACEBOOK_PAGE', account: 'test-page-268', exportId: 'cut', sha256, mediaRevision: card.mediaRevision,
  });
  const retried = await deliver(found, 1, 'retry');
  expect(retried.entries.map((e) => e.status)).toEqual(['CONFIRMED', 'CONFIRMED', 'MANUAL']);
  expect(retried.entries[0].receipt).toEqual(page);
  expect(retried.entries[1].receipt?.id).not.toBe(page?.id);
  await expect(deliver(retried, 1, 'retry')).rejects.toThrow();
  await expect(deliver(retried, 0, 'reconcile')).rejects.toThrow();
  await expect(deliver(retried, 2, 'confirm', 'javascript:alert(1)')).rejects.toThrow();
  const link = 'https://manual.invalid/status/1';
  const confirmed = await deliver(retried, 2, 'confirm', link);
  expect(confirmed.entries[2].receipt).toMatchObject({ link, publisher: 'manual', exportId: photoId });
  flat.status = 'WITHDRAWN';
  expect((await calendar()).entries.map((e) => e.receipt)).toEqual(confirmed.entries.map((e) => e.receipt));
});

it('keeps an unknown acceptance recoverable after withdrawal while blocking stale sends and manual proof', async () => {
  const { week, flat } = await recovery();
  const failed = await deliver(await deliver(week, 0, 'simulate'), 1, 'simulate');
  flat.askingPrice.amountMicros++;
  await expect(deliver(failed, 1, 'retry')).rejects.toThrow();
  flat.status = 'WITHDRAWN';
  const stopped = await calendar();
  await expect(deliver(stopped, 2, 'confirm')).rejects.toThrow();
  const found = await deliver(stopped, 0, 'reconcile');
  expect(found.entries[0].receipt?.version).toBe(week.entries[0].version);
  expect(found.entries.slice(1).every((e) => !e.receipt)).toBe(true);
});

it('rejects the wrong approval, a replaced export, and delivery attempts by a restricted seat', async () => {
  const { week, bytes } = await recovery();
  const command = { action: 'simulate', campaignId: id, revision: week.revision,
    id: week.entries[0].id, version: week.entries[0].version } as const;
  expect(await releases(api, NO_ACCESS, command)).toEqual({ ok: false, reason: 'forbidden' });
  await expect(calendar({ ...command, version: week.entries[1].version })).rejects.toThrow();
  bytes.cut = clip(5);
  await expect(calendar(command)).rejects.toThrow();
  expect((await calendar()).entries.every((e) => !e.receipt)).toBe(true);
});

it.each(['TIKTOK', 'FACEBOOK_GROUP', 'MANUAL'] as const)('keeps %s manual until explicit confirmation', async (channel) => {
  await prepare();
  vi.stubEnv('RELEASE_TEST_SINK', 'recovery');
  const task = await approve(await save(1, { ...reel, channel, account: 'test-page-268' }));
  expect(task.entries[0]).toMatchObject({ status: 'MANUAL', copy: reel.copy, url: 'https://private.test/cut' });
  await expect(deliver(task, 0, 'simulate')).rejects.toThrow();
  expect((await deliver(task, 0, 'confirm')).entries[0].receipt).toMatchObject({ publisher: 'manual', link: null });
});

it('keeps an unknown result locked without exactly one authentic acceptance', async () => {
  const { week } = await recovery();
  const lost = await deliver(week, 0, 'simulate');
  const { releasePlan } = card as typeof card & {
    releasePlan: { acceptances: { id: string }[] };
  };
  const [accepted] = releasePlan.acceptances;
  for (const records of [[], [accepted, accepted], [{ ...accepted, id: 'wrong' }]]) {
    releasePlan.acceptances = records;
    await expect(deliver(lost, 0, 'reconcile')).rejects.toThrow();
    await expect(deliver(lost, 0, 'retry')).rejects.toThrow();
    expect((await calendar()).entries[0].status).toBe('UNCERTAIN');
  }
});

it('keeps a disconnected Page manual even if a test sink later appears', async () => {
  await prepare();
  const task = await approve(await save(1, { ...reel, account: 'test-page-268' }));
  vi.stubEnv('RELEASE_TEST_SINK', 'recovery');
  await expect(deliver(task, 0, 'simulate')).rejects.toThrow();
  const confirmed = await deliver(task, 0, 'confirm');
  expect(confirmed.entries[0].receipt?.publisher).toBe('manual');
  await expect(deliver(confirmed, 0, 'confirm')).rejects.toThrow();
});
