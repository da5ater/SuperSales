// A photo or video a realtor sends while adding a flat (B18 slice 3, #90). It is fetched the moment it arrives,
// since Meta's download url lives a few minutes, and kept as an INTERNAL Media with no listing yet; "تمام" links it
// (src/realtor-line/publish.ts). Its id comes from the WhatsApp message id, so a retry stores nothing twice.
import { createHash } from 'node:crypto';

import { MEDIA, uid } from 'src/ids';
import { createOnce, type createApi, WITH_DELETED } from 'src/jobs/api';
import { fetchMedia, type FetchMedia } from 'src/realtor-line/whatsapp';

export type MediaApi = Pick<
  ReturnType<typeof createApi>,
  'readAll' | 'readWhereIn' | 'createMany' | 'uploadFile'
>;

export type DraftMedia = { id: string; kind: 'PHOTO' | 'VIDEO' };

export type Stored =
  | { outcome: 'stored'; media: DraftMedia }
  // The same bytes are already on file (B9's checksum rule): not stored again, and not added to this draft.
  | { outcome: 'duplicate' }
  | { outcome: 'failed' };

export const realtorMediaId = (messageId: string) =>
  uid(`realtorLine.${messageId}.media`);

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
};

export type StoreInput = Omit<FetchMedia, 'mediaId'> & {
  messageId: string;
  kind: DraftMedia['kind'];
  waMediaId: string;
};

export const storeMedia = async (
  api: MediaApi,
  { messageId, kind, waMediaId, ...graph }: StoreInput,
): Promise<Stored> => {
  const id = realtorMediaId(messageId);
  // Trashed rows count: a person who trashed it decided, and a retry must not bring it back.
  if (
    (
      await api.readWhereIn<{ id: string }>(
        'medias',
        'id',
        'id',
        [id],
        WITH_DELETED,
      )
    ).length
  )
    return { outcome: 'stored', media: { id, kind } };
  let file: { bytes: Uint8Array; mimeType: string };
  try {
    file = await fetchMedia({ ...graph, mediaId: waMediaId });
  } catch (error) {
    console.error(
      `realtor line: media of ${messageId} not stored: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return { outcome: 'failed' };
  }
  const checksum = createHash('sha256').update(file.bytes).digest('hex');
  if (
    (
      await api.readAll<{ id: string }>(
        'medias',
        'id',
        `{ checksum: { eq: ${JSON.stringify(checksum)} } ${WITH_DELETED} }`,
      )
    ).length
  )
    return { outcome: 'duplicate' };
  const label = `whatsapp-${waMediaId}.${
    EXTENSION[file.mimeType] ??
    file.mimeType.split('/')[1].replace(/[^\w]/g, '')
  }`;
  const fileId = await api.uploadFile(
    file.bytes,
    label,
    file.mimeType,
    MEDIA.field.file,
  );
  const row: { id: string } & Record<string, unknown> = {
    id,
    name: kind === 'PHOTO' ? 'صورة من خط الوسطاء' : 'فيديو من خط الوسطاء',
    kind,
    stage: 'RAW',
    // Only a person makes a file public; what a realtor sends is internal until then.
    visibility: 'INTERNAL',
    file: [{ fileId, label }],
    // Hashed here, so media-file finds it unchanged and only adds a photo's thumbnail.
    checksum,
  };
  await createOnce(api, 'Media', 'Medias', [row]);
  return { outcome: 'stored', media: { id, kind } };
};
