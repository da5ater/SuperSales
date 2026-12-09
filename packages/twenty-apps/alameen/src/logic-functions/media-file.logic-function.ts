import { createHash } from 'node:crypto';

import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { LOGIC_FUNCTION_B9, MEDIA, uid } from 'src/ids';
import { createApi, WITH_DELETED } from 'src/jobs/api';
import {
  afterHash,
  beforeHash,
  DUPLICATE_TASK_TITLE,
  duplicateTaskKey,
  needsThumbnail,
  type StoredMedia,
} from 'src/media/media-file';
import { makeThumbnail } from 'src/media/thumbnail';

type Api = ReturnType<typeof createApi>;

const FIELDS = 'id name kind deletedAt checksum file { fileId label url } thumbnail { fileId }';
// Photos larger than this are hashed but get no thumbnail, so one run never holds a huge file in memory.
const MAX_THUMBNAIL_SOURCE_BYTES = 40 * 1024 * 1024;
// The nightly repair handles at most this many media, one at a time.
const NIGHTLY_LIMIT = 50;

// sha256 of the stream; the bytes are kept only when asked for and small enough for a thumbnail.
const hashStream = async (stream: ReadableStream<Uint8Array>, keepBytes: boolean) => {
  const hash = createHash('sha256');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    hash.update(chunk);
    size += chunk.length;
    if (keepBytes && size <= MAX_THUMBNAIL_SOURCE_BYTES) chunks.push(chunk);
  }
  return { hash: hash.digest('hex'), size, bytes: keepBytes && size <= MAX_THUMBNAIL_SOURCE_BYTES ? Buffer.concat(chunks) : null };
};

const updateMedia = (api: Api, id: string, data: Record<string, unknown>) =>
  api.gql('mutation($id: UUID!, $data: MediaUpdateInput!) { updateMedia(id: $id, data: $data) { id } }', { id, data });

const findTwin = async (api: Api, hash: string, selfId: string) =>
  (
    await api.readAll<{ id: string; deletedAt: string | null }>(
      'medias',
      'id deletedAt',
      `{ checksum: { eq: ${JSON.stringify(hash)} }, id: { neq: ${JSON.stringify(selfId)} }, ${WITH_DELETED} }`,
    )
  )[0] ?? null;

// The task that says which media was kept, created once (its id comes from the destroyed media's id).
const ensureDuplicateTask = async (api: Api, media: StoredMedia, twinId: string) => {
  const taskId = uid(duplicateTaskKey(media.id));
  const targetId = uid(`${duplicateTaskKey(media.id)}.media`);
  const existing = new Set((await api.readWhereIn<{ id: string }>('tasks', 'id', 'id', [taskId], WITH_DELETED)).map((t) => t.id));
  await api.createMany(
    'Task',
    'Tasks',
    existing.has(taskId)
      ? []
      : [
          {
            id: taskId,
            title: `${DUPLICATE_TASK_TITLE}: ${media.name ?? media.file?.[0]?.label ?? ''}`.trim(),
            taskKind: 'DUPLICATE_MEDIA',
            status: 'TODO',
            bodyV2: { markdown: 'الملف ده كان مرفوع قبل كده، فالنسخة الجديدة اتشالت وفضل الملف القديم (مربوط بالمهمة دي).' },
          },
        ],
  );
  const targets = new Set((await api.readWhereIn<{ id: string }>('taskTargets', 'id', 'id', [targetId], WITH_DELETED)).map((t) => t.id));
  await api.createMany('TaskTarget', 'TaskTargets', targets.has(targetId) ? [] : [{ id: targetId, taskId, targetMediaId: twinId }]);
};

const isDuplicateEntry = (error: unknown) => /DUPLICATE_ENTRY|duplicate entry/i.test(String(error));

export const handleMedia = async (api: Api, id: string) => {
  const started = Date.now();
  const media = (await api.readWhereIn<StoredMedia>('medias', FIELDS, 'id', [id], WITH_DELETED))[0] ?? null;
  const first = beforeHash(media);
  const log = (outcome: string, extra: object = {}) => {
    const summary = { id, outcome, ...extra, ms: Date.now() - started };
    console.log(JSON.stringify(summary));
    return summary;
  };

  if (first === 'skip' || first === 'nothing') return log(first);
  if (first === 'clear') {
    await updateMedia(api, id, { checksum: null, thumbnail: [], widthPx: null, heightPx: null });
    return log('cleared');
  }

  const stored = media!;
  const { hash, size, bytes } = await hashStream(await api.download(stored.file![0].url!), needsThumbnail(stored));

  // A second pass only when the checksum write lost a race to a twin that wrote it first.
  for (let attempt = 0; ; attempt++) {
    const decision = afterHash(stored, hash, await findTwin(api, hash, id));

    if (decision.step === 'unchanged') return log('unchanged', { bytes: size });
    if (decision.step === 'duplicate') {
      await ensureDuplicateTask(api, stored, decision.twinId);
      if (decision.restoreTwin) await api.gql('mutation($id: UUID!) { restoreMedia(id: $id) { id } }', { id: decision.twinId });
      // Destroy, not trash: only a destroy deletes the stored file.
      await api.gql('mutation($id: UUID!) { destroyMedia(id: $id) { id } }', { id });
      return log('duplicate', { kept: decision.twinId, restored: decision.restoreTwin, bytes: size });
    }

    if (decision.writeChecksum) {
      try {
        await updateMedia(api, id, { checksum: hash });
      } catch (error) {
        if (attempt === 0 && isDuplicateEntry(error)) continue;
        throw error;
      }
    }
    if (!decision.thumbnail || bytes === null) return log('kept', { bytes: size, thumbnail: false });

    try {
      const { webp, widthPx, heightPx } = await makeThumbnail(bytes);
      const label = `${stored.name ?? 'thumbnail'}.webp`;
      const fileId = await api.uploadFile(webp, label, 'image/webp', MEDIA.field.thumbnail);
      await updateMedia(api, id, { thumbnail: [{ fileId, label }], widthPx, heightPx });
      return log('kept', { bytes: size, thumbnail: webp.length });
    } catch (error) {
      // A file sharp cannot read keeps its checksum; the nightly run tries the thumbnail again.
      return log('kept', { bytes: size, thumbnail: false, thumbnailError: String(error).slice(0, 200) });
    }
  }
};

// On every media whose file changed (and created, trashed, restored or destroyed ones): hash it, keep the first
// copy of any bytes and destroy a later one, and make a photo's thumbnail. Nightly, the same for media with a
// file and no checksum, or a photo with no thumbnail: the backfill and the repair for a missed event.
const handler = async (payload: Partial<DatabaseEventPayload>) => {
  const api = createApi();
  if (payload.recordId) return handleMedia(api, payload.recordId);

  const started = Date.now();
  const all = await api.readAll<StoredMedia>('medias', 'id kind deletedAt checksum file { fileId } thumbnail { fileId }');
  const pending = all.filter((m) => (m.file?.length ?? 0) > 0 && (m.checksum === null || needsThumbnail(m))).slice(0, NIGHTLY_LIMIT);
  const outcomes: string[] = [];
  for (const media of pending) outcomes.push((await handleMedia(api, media.id)).outcome);

  const summary = { read: all.length, handled: pending.length, outcomes, apiCalls: api.calls(), ms: Date.now() - started };
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B9.mediaFile,
  name: 'media-file',
  description: 'Fingerprint each media file, keep one copy of the same bytes, and make photo thumbnails',
  timeoutSeconds: 300,
  handler,
  databaseEventTriggerSettings: { eventName: 'media.*', updatedFields: ['file'] },
  // 03:30 worker local time.
  cronTriggerSettings: { pattern: '30 3 * * *' },
});
