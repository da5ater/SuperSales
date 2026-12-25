import { describe, expect, it, vi } from 'vitest';

import { receive, type ReceiveRequest } from 'src/family-intake/receive';
import { MEDIA, OPS_EVENT, uid } from 'src/ids';
import { NO_ACCESS } from 'src/roles/viewer';

const viewer = {
  canRead: () => true, canUpdate: () => true, canReadField: () => true, canUpdateField: () => true, canUploadFiles: true,
};
const listings = [{ id: uid('one'), name: 'شقة ١' }, { id: uid('two'), name: 'شقة ٢' }];
const message: ReceiveRequest = {
  action: 'receive', simulated: true, name: 'تجربة', offerId: uid('offer'), conversation: { id: 'test' },
  sender: { id: 'dad', name: 'بابا' }, index: 1, created_at: '2026-01-01T00:00:00.000Z',
  content: 'شقة ٢', listingIds: listings.map(({ id }) => id),
};
const photo = {
  ...message, content: '',
  attachment: {
    label: 'room-1.png', mimeType: 'image/png',
    base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  },
} satisfies ReceiveRequest;

const fixture = () => {
  const events: Record<string, unknown>[] = [];
  const media: Record<string, unknown>[] = [];
  const api = {
    readWhereIn: async <T>(plural: string, _fields: string, _field: string, ids: readonly string[]) => {
      const rows = plural === 'listings' ? listings : plural === 'opsEvents' ? events : media;
      return rows.filter((row) => ids.includes(String(row.id))) as T[];
    },
    uploadFile: vi.fn(async () => 'file'),
    createMany: vi.fn(async (singular: string, _plural: string, rows: readonly Record<string, unknown>[]) => {
      (singular === 'Media' ? media : events).push(...rows);
      return rows.length;
    }),
  };
  return { api, events, media };
};

describe('simulated Chatwoot intake', () => {
  it('keeps files private and reuses the upload after a failed event write and a redelivery', async () => {
    const { api, media, events } = fixture();
    const write = api.createMany.getMockImplementation()!;
    api.createMany.mockImplementationOnce(write).mockRejectedValueOnce(new Error('offline'));
    expect(await receive(api, viewer, photo)).toEqual({ ok: false, reason: 'failed' });
    expect(await receive(api, viewer, photo)).toEqual({ ok: true });
    expect(await receive(api, viewer, photo)).toEqual({ ok: true });
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
    expect(api.uploadFile).toHaveBeenCalledWith(Buffer.from(photo.attachment.base64, 'base64'), 'room-1.png', 'image/png', MEDIA.field.file);
    expect(media).toEqual([{
      id: expect.any(String), name: message.name, kind: 'PHOTO', visibility: 'INTERNAL', stage: 'RAW',
      file: [{ fileId: 'file', label: 'room-1.png' }],
    }]);
    expect(events).toMatchObject([{
      subjectId: message.offerId, occurredAt: message.created_at, eventType: 'family.intake',
      payload: { conversationId: 'test', messageId: 'chatwoot-test-1', mediaId: media[0].id, kind: 'photo', listingIds: message.listingIds },
    }]);
  });

  it('keeps the supplied simulated transcript and never invents facts for untranscribed audio', async () => {
    const { api, media, events } = fixture();
    const attachment = { label: 'flat.wav', mimeType: 'audio/wav', base64: 'UklGRiYAAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YQIAAAAAAA==' } as const;
    const content = 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه';
    expect(await receive(api, viewer, { ...message, content, attachment })).toEqual({ ok: true });
    expect(media).toMatchObject([{ kind: 'VOICE_NOTE', stage: 'RAW', visibility: 'INTERNAL' }]);
    const bytes = Buffer.from(attachment.base64, 'base64');
    bytes.writeInt16LE(120, 44);
    const second = { ...attachment, base64: bytes.toString('base64') };
    expect(await receive(api, viewer, { ...message, index: 2, content: '', attachment: second })).toEqual({ ok: true });
    expect(await receive(api, viewer, { ...message, index: 3, content: 'الدور التالت', attachment: second })).toEqual({ ok: true });
    expect(events.map((row) => row.payload)).toMatchObject([
      { kind: 'voice', text: content }, { kind: 'voice', text: '' }, { kind: 'voice', text: 'الدور التالت' },
    ]);
  });

  it('narrows candidates only for an exact name from Dad', async () => {
    const { api, events } = fixture();
    await receive(api, viewer, message);
    await receive(api, viewer, { ...message, index: 2, content: 'شقة' });
    await receive(api, viewer, { ...message, index: 3, sender: { id: 'broker', name: 'سمسار' } });
    expect(events.map((row) => row.payload)).toMatchObject([
      { listingIds: [listings[1].id] }, { listingIds: message.listingIds }, { listingIds: message.listingIds },
    ]);
  });

  it('refuses unauthorized uploads, live messages and invalid input before writing', async () => {
    const { api } = fixture();
    for (const restricted of [NO_ACCESS, { ...viewer, canUploadFiles: false },
      ...[MEDIA.object, OPS_EVENT.object].map((id) => ({ ...viewer, canUpdate: (object: string) => object !== id }))]) {
      expect(await receive(api, restricted, photo)).toEqual({ ok: false, reason: 'access' });
    }
    for (const input of [{ simulated: false }, { index: -1 }, { offerId: 'bad' }, { listingIds: [] },
      { attachment: { ...photo.attachment, base64: 'bad' } }, { attachment: { ...photo.attachment, mimeType: 'audio/wav' } }]) {
      expect(await receive(api, viewer, { ...photo, ...input } as ReceiveRequest)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(api.uploadFile).not.toHaveBeenCalled();
    expect(api.createMany).not.toHaveBeenCalled();
  });
});
