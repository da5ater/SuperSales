import { validate } from 'uuid';

import { LISTING, MEDIA, OPS_EVENT, uid } from 'src/ids';
import { type createApi, createOnce, WITH_DELETED } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';

type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn' | 'createMany' | 'uploadFile'>;
type Attachment = { base64: string; label: string; mimeType: 'audio/wav' | 'image/png' };
export type ReceiveRequest = {
  action: 'receive';
  simulated: true;
  name: string;
  offerId: string;
  conversation: { id: string };
  sender: { id: 'dad' | 'broker'; name: string };
  index: number;
  created_at: string;
  content: string;
  listingIds: string[];
  attachment?: Attachment;
};

const event = OPS_EVENT.field;
const media = MEDIA.field;
const eventFields = [event.name, event.eventType, event.module, event.version, event.subjectObject, event.subjectId, event.occurredAt, event.payload];
const mediaFields = [media.name, media.kind, media.stage, media.visibility, media.file];

const writable = (viewer: ViewerAccess, object: string, fields: string[]) =>
  viewer.canRead(object) && viewer.canUpdate(object) &&
  fields.every((field) => viewer.canReadField(object, field) && viewer.canUpdateField(object, field));

const decode = ({ base64, label, mimeType }: Attachment) => {
  if (typeof base64 !== 'string' || base64.length > 2_000_000 || typeof label !== 'string') return null;
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) return null;
  if (mimeType === 'audio/wav' && label === 'flat.wav' && bytes.length > 44 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.readUInt32LE(4) === bytes.length - 8 &&
    bytes.toString('latin1', 8, 16) === 'WAVEfmt ' && bytes.toString('latin1', 36, 40) === 'data' &&
    bytes.readUInt32LE(40) === bytes.length - 44) return bytes;
  if (mimeType === 'image/png' && /^[\w-]{1,80}\.png$/.test(label) &&
    bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' && bytes.toString('latin1', 12, 16) === 'IHDR' &&
    bytes.toString('latin1', bytes.length - 8, bytes.length - 4) === 'IEND') return bytes;
  return null;
};

const invalid = { ok: false, reason: 'invalid' } as const;
const access = { ok: false, reason: 'access' } as const;
const success = { ok: true } as const;
const named = (value: string) => typeof value === 'string' && value.length <= 200 && value.trim().length > 0;

export const receive = async (api: Api, viewer: ViewerAccess, request: ReceiveRequest) => {
  const { name, offerId, conversation, sender, index, created_at, content, listingIds, attachment } = request;
  if (!writable(viewer, OPS_EVENT.object, eventFields) || !viewer.canRead(LISTING.object) ||
    !viewer.canReadField(LISTING.object, LISTING.field.name)) return access;
  if (attachment && (!viewer.canUploadFiles || !writable(viewer, MEDIA.object, mediaFields))) return access;
  if (request.simulated !== true || !named(name) || !validate(offerId) || !named(conversation?.id) ||
    !named(sender?.name) || (sender.id !== 'dad' && sender.id !== 'broker') || !Number.isSafeInteger(index) || index < 0 ||
    typeof created_at !== 'string' || !Number.isFinite(Date.parse(created_at)) || typeof content !== 'string' || content.length > 4096 ||
    !Array.isArray(listingIds) || !listingIds.length || listingIds.length > 100 || !listingIds.every(validate) ||
    new Set(listingIds).size !== listingIds.length) return invalid;
  const bytes = attachment && decode(attachment);
  if (attachment !== undefined ? !bytes : !content.trim()) return invalid;

  const conversationId = conversation.id;
  const messageId = `chatwoot-${conversationId}-${index}`;
  const id = uid(`family.intake.${messageId}`);
  try {
    const [prior] = await api.readWhereIn<{ subjectId: string }>('opsEvents', 'subjectId', 'id', [id], WITH_DELETED);
    if (prior) return prior.subjectId === offerId ? success : invalid;
    const candidates = await api.readWhereIn<{ id: string; name: string }>('listings', 'id name', 'id', listingIds);
    if (candidates.length !== listingIds.length) return invalid;
    const matches = sender.id === 'dad' && !attachment ? candidates.filter((row) => row.name === content.trim()) : [];
    const kind = !attachment ? 'text' : attachment.mimeType === 'audio/wav' ? 'voice' : 'photo';
    const mediaId = uid(`family.media.${messageId}`);
    if (attachment && bytes && !(await api.readWhereIn('medias', 'id', 'id', [mediaId], WITH_DELETED)).length) {
      const { label, mimeType } = attachment;
      const fileId = await api.uploadFile(bytes, label, mimeType, MEDIA.field.file);
      const row = {
        id: mediaId, name, kind: kind === 'voice' ? 'VOICE_NOTE' : 'PHOTO',
        stage: 'RAW', visibility: 'INTERNAL', file: [{ fileId, label }],
      };
      await createOnce(api, 'Media', 'Medias', [row]);
    }
    const payload = {
      messageId, conversationId, source: sender.id, sender: sender.name, kind,
      text: kind === 'voice' ? 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه' : content,
      listingIds: matches.length === 1 ? [matches[0].id] : listingIds,
      ...(attachment && { mediaId }),
    };
    const row = {
      id, name, eventType: 'family.intake', module: 'family', version: 1,
      subjectObject: 'conversation', subjectId: offerId, occurredAt: created_at, payload,
    };
    await createOnce(api, 'OpsEvent', 'OpsEvents', [row]);
    return success;
  } catch {
    return { ok: false, reason: 'failed' } as const;
  }
};
