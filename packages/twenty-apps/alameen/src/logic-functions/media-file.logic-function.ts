import { createHash } from 'node:crypto';

import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { vivia } from 'src/command-center/modules/vivia.module';
import { LOGIC_FUNCTION_B9, MEDIA, uid } from 'src/ids';
import { createApi, WITH_DELETED } from 'src/jobs/api';
import { afterHash, beforeHash, duplicateTask, duplicateTaskKey, type StoredMedia, type Twin } from 'src/media/media-file';
import { makeThumbnail } from 'src/media/thumbnail';
import { tracked } from 'src/running/track';

export type Api = Pick<ReturnType<typeof createApi>, 'gql' | 'readAll' | 'readWhereIn' | 'createMany' | 'uploadFile' | 'download'>;

const FIELDS = 'id name kind deletedAt listingId checksum file { fileId label url } thumbnail { fileId }';
const TWIN_FIELDS = 'id deletedAt name listingId listing { name }';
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

const NO_THUMBNAIL = { thumbnail: [], widthPx: null, heightPx: null };

const findTwin = async (api: Api, hash: string, selfId: string) =>
  (
    await api.readAll<Twin>('medias', TWIN_FIELDS, `{ checksum: { eq: ${JSON.stringify(hash)} }, id: { neq: ${JSON.stringify(selfId)} } ${WITH_DELETED} }`)
  )[0] ?? null;

const wasSent = async (api: Api, mediaId: string) =>
  (await api.readAll<{ id: string }>('mediaSends', 'id', `{ mediaId: { eq: ${JSON.stringify(mediaId)} } ${WITH_DELETED} }`)).length > 0;

const existingIds = async (api: Api, plural: string, ids: readonly string[]) =>
  new Set((await api.readWhereIn<{ id: string }>(plural, 'id', 'id', ids, WITH_DELETED)).map((row) => row.id));

// The task that says which media was kept, created once (its ids come from the duplicate's id). It targets the
// kept media, and the duplicate's listing when the kept one is not on it.
const ensureDuplicateTask = async (api: Api, media: StoredMedia, twin: Twin, destroyed: boolean) => {
  const key = duplicateTaskKey(media.id);
  const taskId = uid(key);
  const { title, markdown, listingId } = duplicateTask(media, twin, destroyed);
  const targets = [
    { id: uid(`${key}.media`), taskId, targetMediaId: twin.id },
    ...(listingId === null ? [] : [{ id: uid(`${key}.listing`), taskId, targetListingId: listingId }]),
  ];

  if (!(await existingIds(api, 'tasks', [taskId])).has(taskId)) {
    await api.createMany('Task', 'Tasks', [{ id: taskId, title, taskKind: 'DUPLICATE_MEDIA', status: 'TODO', bodyV2: { markdown } }]);
  }
  const existingTargets = await existingIds(api, 'taskTargets', targets.map((t) => t.id));
  await api.createMany('TaskTarget', 'TaskTargets', targets.filter((t) => !existingTargets.has(t.id)));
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
    await updateMedia(api, id, { checksum: null, ...NO_THUMBNAIL });
    return log('cleared');
  }

  const stored = media!;
  // A photo's bytes are kept: whether it needs a new thumbnail is known only once the hash shows a new file.
  const { hash, size, bytes } = await hashStream(await api.download(stored.file![0].url!), stored.kind === 'PHOTO');

  // A second pass only when the checksum write lost a race to a twin that wrote it first.
  for (let attempt = 0; ; attempt++) {
    const twin = await findTwin(api, hash, id);
    const decision = afterHash(stored, hash, twin, twin !== null && (await wasSent(api, id)));

    if (decision.step === 'unchanged') return log('unchanged', { bytes: size });
    if (decision.step === 'duplicate') {
      await ensureDuplicateTask(api, stored, twin!, decision.destroy);
      if (decision.restoreTwin) await api.gql('mutation($id: UUID!) { restoreMedia(id: $id) { id } }', { id: decision.twinId });
      if (decision.destroy) {
        // Destroy, not trash: only a destroy deletes the stored file.
        await api.gql('mutation($id: UUID!) { destroyMedia(id: $id) { id } }', { id });
        return log('duplicate', { kept: decision.twinId, restored: decision.restoreTwin, bytes: size });
      }
      // Sent, so kept for its history; with no checksum it is not Vivia's (isViviaMedia), and the twin is.
      if (stored.checksum !== null || (stored.thumbnail?.length ?? 0) > 0) await updateMedia(api, id, { checksum: null, ...NO_THUMBNAIL });
      return log('duplicate-kept-sent', { kept: decision.twinId, restored: decision.restoreTwin, bytes: size });
    }

    if (decision.writeChecksum) {
      try {
        // A replaced photo's old thumbnail and size go with its old checksum, so they never describe the new file.
        await updateMedia(api, id, { checksum: hash, ...(stored.kind === 'PHOTO' ? NO_THUMBNAIL : {}) });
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
      // The checksum is set, which marks the media processed: the nightly run does not try again, so a file
      // sharp cannot read is not retried forever. This log line is the record; uploading the file again retries.
      return log('kept', { bytes: size, thumbnail: false, thumbnailError: String(error).slice(0, 200) });
    }
  }
};

// The backfill and the repair for a missed event: media with a file and no checksum, except those kept on
// purpose without one (a sent duplicate, which has its duplicate task). One failure is logged and the run
// goes on to the next media.
export const runNightly = async (api: Api) => {
  const started = Date.now();
  const unhashed = (await api.readAll<Pick<StoredMedia, 'id' | 'file'>>('medias', 'id file { fileId }', '{ checksum: { is: NULL } }')).filter(
    (m) => (m.file?.length ?? 0) > 0,
  );
  const flagged = await existingIds(api, 'tasks', unhashed.map((m) => uid(duplicateTaskKey(m.id))));
  const pending = unhashed.filter((m) => !flagged.has(uid(duplicateTaskKey(m.id)))).slice(0, NIGHTLY_LIMIT);

  const outcomes: string[] = [];
  for (const media of pending) {
    try {
      outcomes.push((await handleMedia(api, media.id)).outcome);
    } catch (error) {
      console.log(JSON.stringify({ id: media.id, outcome: 'failed', error: String(error).slice(0, 200) }));
      outcomes.push('failed');
    }
  }
  return { read: unhashed.length, handled: pending.length, outcomes, ms: Date.now() - started };
};

// On every media whose file changed (and created, trashed, restored or destroyed ones): hash it, keep the first
// copy of any bytes and destroy a later one, and make a photo's thumbnail. Nightly, runNightly.
const handler = async (payload: Partial<DatabaseEventPayload>) => {
  const api = createApi();
  if (payload.recordId) return handleMedia(api, payload.recordId);

  const summary = { ...(await runNightly(api)), apiCalls: api.calls() };
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B9.mediaFile,
  name: 'media-file',
  description: 'Fingerprint each media file, keep one copy of the same bytes, and make photo thumbnails',
  timeoutSeconds: 300,
  handler: tracked(vivia, 'mediaFile', handler, { only: (payload) => !payload.recordId }),
  databaseEventTriggerSettings: reactionSettings(vivia.reactions.mediaFile),
  // 03:30 worker local time.
  cronTriggerSettings: { pattern: '30 3 * * *' },
});
