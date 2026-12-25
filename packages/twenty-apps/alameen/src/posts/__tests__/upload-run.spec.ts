import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { draftPostId, handleUpload, uploadedMediaId } from 'src/posts/upload-run';
import { type Run } from 'src/running/track';

const LISTING = '00000000-0000-4000-8000-000000000001';
const FILES = ['f1', 'f2', 'f3'].map((fileId) => ({ fileId, label: `${fileId}.jpg`, extension: 'jpg', url: null }));

const mediaId = (fileId: string) => uploadedMediaId(LISTING, fileId);

const fakeApi = (files: { fileId: string; label: string; url: string | null }[] = FILES) => {
  const staged = { postUpload: files };
  const photos = ['f1', 'f2', 'f3'].map(mediaId).concat('vivia-repair', 'twin').map((id) => ({
    id, kind: 'PHOTO', createdAt: '2026-01-01', file: id === mediaId('f3') ? [] : [{ fileId: id }],
  }));
  const writes: { id: string; value: string }[] = [];
  const api = {
    readWhereIn: vi.fn(async (plural: string, _fields: string, by: string, ids: string[]) => {
      if (plural === 'listings') return [staged];
      if (by === 'postId') return [];
      return photos.filter((photo) => ids.includes(photo.id));
    }),
    readAll: vi.fn(async (plural: string, _fields: string, filter: string) => {
      if (plural === 'medias') return filter.includes('checksum: { eq:') ? [{ id: 'twin' }] : photos;
      if (!filter.includes('status:')) return [];
      return filter.includes('channel: { eq: FB_PAGE }') ? [] : [{ id: 'group', postType: 'PHOTO' }];
    }),
    gql: vi.fn(async (query: string, variables: { data: typeof staged }) => {
      if (query.includes('updateListing')) staged.postUpload = variables.data.postUpload;
      return {};
    }),
    updateByValue: vi.fn(async (singular: string, _plural: string, changes: typeof writes) => {
      if (singular === 'Media') writes.push(...changes);
      return changes.length;
    }),
    createMany: vi.fn(async (_singular: string, _plural: string, rows: unknown[]) => rows.length),
  } as unknown as Api;
  return { api, staged, writes };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

// A run on which أوقف was pressed after the job's first step.
const stoppedAfterFirstFile = () => {
  let steps = 0;
  const run: Run = {
    step: () => {
      steps++;
    },
    get stopRequested() {
      return steps >= 1;
    },
    throwIfStopped: () => {},
  };
  return run;
};

describe('handleUpload', () => {
  it('writes nothing back to the field after a stop, so no new run starts, and still drafts what it made', async () => {
    const { api, staged, writes } = fakeApi();

    const summary = await handleUpload(api, LISTING, stoppedAfterFirstFile());

    expect(summary.files).toEqual([{ fileId: 'f1', outcome: 'existed', mediaId: mediaId('f1') }]);
    expect(staged.postUpload).toBe(FILES);
    expect(writes).toEqual([{ id: mediaId('f1'), value: draftPostId(mediaId('f1')) }]);
  });

  it('drafts a newly uploaded photo while leaving failed files staged', async () => {
    vi.stubGlobal('fetch', async (url: string) => url.endsWith('/metadata')
      ? Response.json({ data: { uploadFilesFieldFileByUniversalIdentifier: { id: 'stored' } } })
      : new Response('new photo'));
    const failed = { fileId: 'failed', label: 'missing.jpg', url: null };
    const { api, staged, writes } = fakeApi([{ ...FILES[0], url: 'https://server.test/new' }, failed]);
    vi.mocked(api.readWhereIn).mockResolvedValueOnce([{ ...staged }]).mockResolvedValueOnce([]);
    vi.mocked(api.readAll).mockResolvedValueOnce([]);

    const summary = await handleUpload(api, LISTING);

    expect(summary.files[0]).toEqual({ fileId: 'f1', outcome: 'created', mediaId: mediaId('f1') });
    expect(writes).toEqual([{ id: mediaId('f1'), value: draftPostId(mediaId('f1')) }]);
    expect(staged.postUpload).toEqual([{ fileId: failed.fileId, label: failed.label }]);
  });

  it('groups only staged photos with files in a Page draft, leaving repairs and checksum twins alone', async () => {
    vi.stubGlobal('fetch', async () => new Response('duplicate'));
    const { api, staged, writes } = fakeApi([...FILES, { fileId: 'copy', label: 'copy.jpg', url: 'https://server.test/copy' }]);

    const summary = await handleUpload(api, LISTING);

    expect(summary.files[FILES.length]).toEqual({ fileId: 'copy', outcome: 'duplicate', mediaId: 'twin' });
    expect(staged.postUpload).toEqual([]);
    expect(api.createMany).toHaveBeenCalledWith('Post', 'Posts', [
      expect.objectContaining({ listingId: LISTING, channel: 'FB_PAGE', status: 'DRAFT', postType: 'CAROUSEL' }),
    ]);
    const ids = [mediaId('f1'), mediaId('f2')].sort();
    expect(writes).toEqual(ids.map((id) => ({ id, value: draftPostId(ids[0]) })));
    expect(api.updateByValue).toHaveBeenCalledWith('Media', 'Medias', writes, expect.any(Function),
      expect.stringContaining(`listingId: { eq: "${LISTING}" } postId: { is: NULL } stage: { eq: EDITED } visibility: { eq: INTERNAL }`));
  });

  it('retries the staged photos in a new draft when the open Page draft closes during extension', async () => {
    const { api, staged, writes } = fakeApi();
    vi.mocked(api.readAll).mockResolvedValueOnce([{ id: 'closing', postType: 'PHOTO' }]);
    vi.mocked(api.updateByValue).mockResolvedValueOnce(0);

    await expect(handleUpload(api, LISTING)).rejects.toThrow();
    expect(staged.postUpload).toBe(FILES);
    expect(writes).toEqual([]);

    const retry = await handleUpload(api, LISTING);
    expect(retry.drafts).toEqual({ created: 1, extended: 0 });
    const ids = [mediaId('f1'), mediaId('f2')].sort();
    expect(writes).toEqual(ids.map((id) => ({ id, value: draftPostId(ids[0]) })));
    expect(staged.postUpload).toEqual([]);
  });

  it('keeps staging when only some of the photos could be assigned', async () => {
    const { api, staged } = fakeApi();
    vi.mocked(api.updateByValue).mockResolvedValueOnce(1);

    await expect(handleUpload(api, LISTING)).rejects.toThrow();
    expect(staged.postUpload).toBe(FILES);
  });

  it('keeps staging through a failed draft write so the next run can retry', async () => {
    const { api, staged, writes } = fakeApi();
    vi.mocked(api.createMany).mockRejectedValueOnce(new Error('interrupted'));

    await expect(handleUpload(api, LISTING)).rejects.toThrow('interrupted');
    expect(staged.postUpload).toBe(FILES);
    await handleUpload(api, LISTING);
    expect(writes).toHaveLength(2);
    expect(staged.postUpload).toEqual([]);
  });
});
