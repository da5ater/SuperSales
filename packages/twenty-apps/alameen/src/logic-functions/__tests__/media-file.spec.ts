import { createHash } from 'node:crypto';

import Sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { isolate } from 'src/command-center/emit';
import { uid } from 'src/ids';
import { type Api, handleMedia, runNightly } from 'src/logic-functions/media-file.logic-function';
import { DUPLICATE_TASK_TITLE, duplicateTaskKey, SENT_DUPLICATE_TASK_TITLE } from 'src/media/media-file';
import { isViviaMedia } from 'src/vivia/media';

type Media = {
  id: string;
  name: string | null;
  kind: string;
  deletedAt: string | null;
  listingId: string | null;
  checksum: string | null;
  file: { fileId: string; label: string; url: string }[];
  thumbnail: { fileId: string; label?: string }[];
  widthPx?: number | null;
  heightPx?: number | null;
};
type Row = Record<string, unknown> & { id: string };

const png = (width: number, height: number, r = 200) =>
  Sharp({ create: { width, height, channels: 3, background: { r, g: 120, b: 40 } } })
    .png()
    .toBuffer();
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const LISTING_NAMES: Record<string, string> = { L1: 'شقة وسط البلد', L2: 'شقة الجيش' };

// A fake Twenty holding media, sends, tasks and task targets. Filters are read the way the function writes
// them (eq, neq, in, is NULL; trashed rows only with the WITH_DELETED fragment), checksum is unique like the
// real index, and every write is logged in order.
const fakeTwenty = (medias: Media[], blobs: Record<string, Uint8Array | 'missing'>, sends: Row[] = []) => {
  const db: Record<string, Row[]> = { medias: medias as unknown as Row[], mediaSends: sends, tasks: [], taskTargets: [] };
  const writes: string[] = [];
  const reads: string[] = [];
  let beforeUpdate: (id: string, data: Record<string, unknown>) => void = () => {};

  const matches = (filter: string) => (row: Row) => {
    if (!filter.includes('deletedAt: { is: NOT_NULL }') && row.deletedAt) return false;
    for (const [, field, op, raw] of filter.matchAll(/(\w+): \{ (eq|neq|in|is): ("[^"]*"|\[[^\]]*\]|NULL|NOT_NULL) \}/g)) {
      if (field === 'deletedAt') continue;
      const value = row[field];
      if (op === 'eq' && value !== JSON.parse(raw)) return false;
      if (op === 'neq' && value === JSON.parse(raw)) return false;
      if (op === 'in' && !(JSON.parse(raw) as unknown[]).includes(value)) return false;
      if (op === 'is' && (raw === 'NULL') !== (value === null || value === undefined)) return false;
    }
    return true;
  };
  const withListing = (row: Row) => ({ ...row, listing: row.listingId ? { name: LISTING_NAMES[row.listingId as string] } : null });

  const readAll = async <T,>(plural: string, _fields: string, filter = '{}'): Promise<T[]> => {
    reads.push(`${plural} ${filter}`);
    return db[plural].filter(matches(filter)).map((row) => (plural === 'medias' ? withListing(row) : { ...row })) as T[];
  };

  const api: Api = {
    readAll,
    readWhereIn: (plural, fields, field, values, extra = '') => readAll(plural, fields, `{ ${field}: { in: ${JSON.stringify(values)} } ${extra} }`),
    createMany: async (singular, plural, rows) => {
      for (const row of rows) writes.push(`create${singular} ${String(row.id)}`);
      db[plural[0].toLowerCase() + plural.slice(1)].push(...(rows as Row[]));
      return rows.length;
    },
    gql: async <T,>(query: string, variables: Record<string, unknown> = {}): Promise<T> => {
      const [, mutation] = /\{ (\w+)\(/.exec(query)!;
      const id = variables.id as string;
      const row = db.medias.find((m) => m.id === id)!;
      if (mutation === 'updateMedia') {
        const data = variables.data as Record<string, unknown>;
        beforeUpdate(id, data);
        if (data.checksum && db.medias.some((m) => m.id !== id && m.checksum === data.checksum)) throw new Error('GraphQL 400: A duplicate entry was detected');
        Object.assign(row, data);
      }
      if (mutation === 'restoreMedia') row.deletedAt = null;
      if (mutation === 'destroyMedia') {
        db.medias = db.medias.filter((m) => m.id !== id);
        db.mediaSends = db.mediaSends.filter((s) => s.mediaId !== id);
      }
      writes.push(`${mutation} ${id}${mutation === 'updateMedia' ? ` ${Object.keys(variables.data as object).join(',')}` : ''}`);
      return {} as T;
    },
    uploadFile: async (_bytes, label) => {
      writes.push(`uploadFile ${label}`);
      return `thumb-${writes.length}`;
    },
    download: async (url) => {
      const bytes = blobs[url];
      if (bytes === 'missing' || bytes === undefined) throw new Error(`download 404: ${url}`);
      return new Blob([bytes as BlobPart]).stream();
    },
  };
  return {
    api,
    db,
    writes,
    reads,
    media: (id: string) => db.medias.find((m) => m.id === id) as unknown as Media | undefined,
    onUpdate: (hook: typeof beforeUpdate) => (beforeUpdate = hook),
  };
};

const media = (id: string, url: string, overrides: Partial<Media> = {}): Media => ({
  id,
  name: id === 'first' ? 'مطبخ قديم' : 'مطبخ',
  kind: 'PHOTO',
  deletedAt: null,
  listingId: 'L1',
  checksum: null,
  file: [{ fileId: `file-${id}`, label: `${id}.png`, url }],
  thumbnail: [],
  ...overrides,
});

describe('handleMedia', () => {
  it('keeps a new photo: checksum, thumbnail and size', async () => {
    const bytes = await png(32, 24);
    const twenty = fakeTwenty([media('a', 'u/a')], { 'u/a': bytes });

    expect((await handleMedia(twenty.api, 'a')).outcome).toBe('kept');
    expect(twenty.media('a')).toMatchObject({ checksum: sha(bytes), widthPx: 32, heightPx: 24, thumbnail: [{ label: 'مطبخ.webp' }] });

    // A rerun writes nothing.
    twenty.writes.length = 0;
    expect((await handleMedia(twenty.api, 'a')).outcome).toBe('unchanged');
    expect(twenty.writes).toEqual([]);
  });

  it('remakes the thumbnail and size of a photo whose file was replaced', async () => {
    const bytes = await png(40, 30, 10);
    const twenty = fakeTwenty(
      [media('a', 'u/new', { checksum: 'old', thumbnail: [{ fileId: 'old-thumb' }], widthPx: 16, heightPx: 16 })],
      { 'u/new': bytes },
    );

    expect((await handleMedia(twenty.api, 'a')).outcome).toBe('kept');
    expect(twenty.media('a')).toMatchObject({ checksum: sha(bytes), widthPx: 40, heightPx: 30 });
    expect(twenty.media('a')!.thumbnail[0].fileId).not.toBe('old-thumb');
  });

  it('drops the old thumbnail of a replaced photo even when the new file cannot be read', async () => {
    const twenty = fakeTwenty([media('a', 'u/bad', { checksum: 'old', thumbnail: [{ fileId: 'old-thumb' }], widthPx: 16 })], {
      'u/bad': new TextEncoder().encode('not an image'),
    });

    expect(await handleMedia(twenty.api, 'a')).toMatchObject({ outcome: 'kept', thumbnail: false });
    expect(twenty.media('a')).toMatchObject({ thumbnail: [], widthPx: null, heightPx: null });
  });

  it('destroys a later copy after its task, naming the kept one and the listing it is on', async () => {
    const bytes = await png(16, 16);
    const twenty = fakeTwenty([media('first', 'u/1', { checksum: sha(bytes) }), media('b', 'u/b', { listingId: 'L2' })], {
      'u/1': bytes,
      'u/b': bytes,
    });

    expect((await handleMedia(twenty.api, 'b')).outcome).toBe('duplicate');

    const taskId = uid(duplicateTaskKey('b'));
    expect(twenty.writes).toEqual([`createTask ${taskId}`, `createTaskTarget ${uid(`${duplicateTaskKey('b')}.media`)}`, `createTaskTarget ${uid(`${duplicateTaskKey('b')}.listing`)}`, 'destroyMedia b']);
    expect(twenty.media('b')).toBeUndefined();
    const [task] = twenty.db.tasks;
    expect(task.title).toBe(`${DUPLICATE_TASK_TITLE}: ${isolate('مطبخ')}`);
    expect((task.bodyV2 as { markdown: string }).markdown).toContain(`الصورة دي موجودة على عرض ${isolate('شقة وسط البلد')}، غيّر العرض بتاعها لو عايزها هنا`);
    expect(twenty.db.taskTargets).toEqual([
      { id: uid(`${duplicateTaskKey('b')}.media`), taskId, targetMediaId: 'first' },
      { id: uid(`${duplicateTaskKey('b')}.listing`), taskId, targetListingId: 'L2' },
    ]);
  });

  it('restores a trashed original before destroying the copy', async () => {
    const bytes = await png(16, 16);
    const twenty = fakeTwenty([media('first', 'u/1', { checksum: sha(bytes), deletedAt: '2026-12-01T00:00:00Z' }), media('b', 'u/b')], {
      'u/b': bytes,
    });

    expect(await handleMedia(twenty.api, 'b')).toMatchObject({ outcome: 'duplicate', restored: true });
    expect(twenty.writes.slice(-2)).toEqual(['restoreMedia first', 'destroyMedia b']);
    expect(twenty.writes[0]).toBe(`createTask ${uid(duplicateTaskKey('b'))}`);
    expect(twenty.media('first')!.deletedAt).toBeNull();
    // Same listing: the task targets only the kept media.
    expect(twenty.db.taskTargets).toHaveLength(1);
  });

  it('hashes again when its checksum write loses the race to a twin, and ends as the duplicate', async () => {
    const bytes = await png(16, 16);
    const twenty = fakeTwenty([media('first', 'u/1'), media('b', 'u/b')], { 'u/1': bytes, 'u/b': bytes });
    // The twin's own run writes the same checksum between this run's twin check and its write.
    twenty.onUpdate((id) => {
      if (id === 'b') twenty.media('first')!.checksum = sha(bytes);
    });

    expect((await handleMedia(twenty.api, 'b')).outcome).toBe('duplicate');
    expect(twenty.media('b')).toBeUndefined();
    expect(twenty.media('first')!.checksum).toBe(sha(bytes));
  });

  it('clears the derived fields of a media whose file was removed', async () => {
    const twenty = fakeTwenty([media('a', 'u/a', { file: [], checksum: 'h', thumbnail: [{ fileId: 't' }], widthPx: 10 })], {});

    expect((await handleMedia(twenty.api, 'a')).outcome).toBe('cleared');
    expect(twenty.media('a')).toMatchObject({ checksum: null, thumbnail: [], widthPx: null, heightPx: null });
  });

  it('keeps a duplicate that was sent, with no checksum, so Vivia never has the same bytes twice', async () => {
    const bytes = await png(16, 16);
    const twenty = fakeTwenty(
      [media('first', 'u/1', { checksum: sha(bytes) }), media('b', 'u/b', { checksum: 'old', thumbnail: [{ fileId: 't' }] })],
      { 'u/b': bytes },
      [{ id: 'send-1', mediaId: 'b' }],
    );

    expect((await handleMedia(twenty.api, 'b')).outcome).toBe('duplicate-kept-sent');
    expect(twenty.writes).not.toContain('destroyMedia b');
    expect(twenty.media('b')).toMatchObject({ checksum: null, thumbnail: [] });
    expect(twenty.db.mediaSends).toHaveLength(1);
    expect(twenty.db.tasks[0].title).toBe(`${SENT_DUPLICATE_TASK_TITLE}: ${isolate('مطبخ')}`);
    const live = { ...twenty.media('b')!, shot: 'KITCHEN', stage: 'EDITED', visibility: 'PUBLIC' };
    expect(isViviaMedia(live, 'L1')).toBe(false);

    // A rerun adds nothing: the task exists and the checksum is already empty.
    twenty.writes.length = 0;
    expect((await handleMedia(twenty.api, 'b')).outcome).toBe('duplicate-kept-sent');
    expect(twenty.writes).toEqual([]);
  });
});

describe('runNightly', () => {
  it('reads only unhashed media, goes on past a failure, and does not retry what is done', async () => {
    const good = await png(16, 16, 1);
    const sentBytes = await png(16, 16, 2);
    const twenty = fakeTwenty(
      [
        media('gone', 'u/gone'),
        media('bad', 'u/bad'),
        media('good', 'u/good'),
        media('first', 'u/1', { checksum: sha(sentBytes) }),
        media('sent', 'u/sent'),
        // Hashed earlier, its thumbnail failed then: processed, not pending.
        media('done', 'u/done', { checksum: 'h-done' }),
      ],
      { 'u/gone': 'missing', 'u/bad': new TextEncoder().encode('not an image'), 'u/good': good, 'u/sent': sentBytes },
      [{ id: 'send-1', mediaId: 'sent' }],
    );

    const first = await runNightly(twenty.api);
    expect(first.outcomes).toEqual(['failed', 'kept', 'kept', 'duplicate-kept-sent']);
    expect(twenty.reads[0]).toBe('medias { checksum: { is: NULL } }');
    expect(twenty.reads.filter((r) => r.startsWith('medias') && !/checksum|id: \{ in/.test(r))).toEqual([]);
    expect(twenty.media('good')!.thumbnail).toHaveLength(1);
    expect(twenty.media('bad')).toMatchObject({ checksum: sha(new TextEncoder().encode('not an image')), thumbnail: [] });

    // The next night: only the media whose download failed is tried again; the unreadable photo and the sent
    // duplicate are not.
    const second = await runNightly(twenty.api);
    expect(second).toMatchObject({ handled: 1, outcomes: ['failed'] });
  });
});
