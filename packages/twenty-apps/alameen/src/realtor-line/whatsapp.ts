import { createHmac, timingSafeEqual } from 'node:crypto';

// The WhatsApp Cloud API boundary of the realtor line (B18, #90): Meta's signature, its webhook body, its
// challenge, one text send and one media download. Everything Meta sends is parsed here; nothing after trusts it less.

export const GRAPH = 'https://graph.facebook.com/v21.0';
const MAX_TEXT = 4096;

// Meta signs the exact bytes it posted with the app secret. An empty secret refuses everything, so a workspace
// that has not set the line up answers no one.
export const verifySignature = (rawBody: string | undefined, header: string | undefined, appSecret: string | undefined): boolean => {
  const secret = appSecret?.trim();
  const given = header?.match(/^sha256=([0-9a-f]{64})$/i)?.[1];
  if (!secret || rawBody === undefined || !given) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest();
  const actual = Buffer.from(given, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

const sameSecret = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

// GET /s/realtor-line: Meta's subscribe handshake. The challenge comes back only for our verify token, and only
// as plain digits and letters, since the route answers it as the page body.
export const challengeAnswer = (query: Record<string, string | undefined>, verifyToken: string | undefined): string => {
  const token = verifyToken?.trim();
  const challenge = query['hub.challenge'] ?? '';
  if (!token || query['hub.mode'] !== 'subscribe' || !sameSecret(query['hub.verify_token'] ?? '', token)) return '';
  return /^[A-Za-z0-9_-]{1,100}$/.test(challenge) ? challenge : '';
};

// What a message carries besides its text. A photo, video or voice note is still on Meta's servers under its
// WhatsApp media id; a pin is two numbers.
export type Attachment =
  | { kind: 'PHOTO' | 'VIDEO' | 'VOICE'; mediaId: string; mimeType: string }
  | { kind: 'PIN'; latitude: number; longitude: number };

// sentAt: when WhatsApp says the realtor sent it (its `timestamp`, epoch seconds), null when missing; a draft's
// messages are folded in this order, since webhooks can arrive out of it. text is a photo's or video's caption, ''
// for none, and always '' for a pin (its place name is Meta's guess, not the realtor's words).
export type Inbound = { phoneNumberId: string; id: string; from: string; text: string; sentAt: Date | null; attachment: Attachment | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const MEDIA_TYPES = { image: 'PHOTO', video: 'VIDEO', audio: 'VOICE' } as const;
// A voice note is "audio/ogg; codecs=opus": a codecs parameter is the one extra allowed.
const MIME = /^(image|video|audio)\/[\w.+-]{1,40}(?:; ?codecs=[\w.+-]{1,20})?$/;
export type MediaFamily = keyof typeof MEDIA_TYPES;
const familyOf = (mimeType: string) => mimeType.split('/')[0] as MediaFamily;

// The text and attachment of one message; null for a type the line does not read (stickers, documents) or a
// malformed one.
const contentOf = (message: Record<string, unknown>): { text: string; attachment: Attachment | null } | null => {
  if (message.type === 'text') {
    const body = isRecord(message.text) ? message.text.body : null;
    return typeof body === 'string' && body.trim() && body.length <= MAX_TEXT ? { text: body.trim(), attachment: null } : null;
  }
  if (message.type === 'image' || message.type === 'video' || message.type === 'audio') {
    const media = message[message.type];
    if (!isRecord(media)) return null;
    const { id, mime_type: mimeType, caption } = media;
    if (typeof id !== 'string' || !/^\d{1,40}$/.test(id)) return null;
    if (typeof mimeType !== 'string' || !MIME.test(mimeType) || familyOf(mimeType) !== message.type) return null;
    // A voice note has no caption: its words come from transcribing it (src/realtor-line/voice.ts).
    const text = message.type !== 'audio' && typeof caption === 'string' && caption.length <= MAX_TEXT ? caption.trim() : '';
    return { text, attachment: { kind: MEDIA_TYPES[message.type], mediaId: id, mimeType } };
  }
  if (message.type === 'location' && isRecord(message.location)) {
    const { latitude, longitude } = message.location;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
    if (!(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) return null;
    return { text: '', attachment: { kind: 'PIN', latitude, longitude } };
  }
  return null;
};

// The messages of a webhook body the line reads (text, photo, video, voice, pin); statuses, other types and anything
// malformed are dropped.
export const parseInbound = (body: unknown): Inbound[] =>
  list(isRecord(body) ? body.entry : null).flatMap((entry) =>
    list(isRecord(entry) ? entry.changes : null).flatMap((change) => {
      const value = isRecord(change) && change.field === 'messages' && isRecord(change.value) ? change.value : null;
      const phoneNumberId = value && isRecord(value.metadata) ? value.metadata.phone_number_id : null;
      if (typeof phoneNumberId !== 'string' || !/^\d{1,30}$/.test(phoneNumberId)) return [];
      return list(value?.messages).flatMap((message) => {
        if (!isRecord(message)) return [];
        const { id, from } = message;
        if (typeof id !== 'string' || !/^[\w.=:+/-]{1,200}$/.test(id)) return [];
        if (typeof from !== 'string' || !/^\d{6,15}$/.test(from)) return [];
        const content = contentOf(message);
        if (!content) return [];
        const seconds = typeof message.timestamp === 'string' && /^\d{1,12}$/.test(message.timestamp) ? Number(message.timestamp) : null;
        return [{ phoneNumberId, id, from, ...content, sentAt: seconds === null ? null : new Date(seconds * 1000) }];
      });
    }),
  );

// The Graph base: Meta itself when empty; a stand-in only over https, or plain http on this machine (verify).
export const graphBase = (custom: string | undefined): string | null => {
  const value = custom?.trim().replace(/\/+$/, '');
  if (!value) return GRAPH;
  try {
    const url = new URL(value);
    const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
    return url.protocol === 'https:' || local ? value : null;
  } catch {
    return null;
  }
};

export type SendText = { graphUrl: string; phoneNumberId: string; token: string; to: string; body: string; fetch: typeof fetch };

// One text reply. Throws with Meta's status, never with the token.
export const sendText = async ({ graphUrl, phoneNumberId, token, to, body, fetch: fetchImpl }: SendText): Promise<void> => {
  const response = await fetchImpl(`${graphUrl}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body } }),
  });
  if (!response.ok) throw new Error(`WhatsApp send answered ${response.status}`);
};

// WhatsApp's own caps: a photo is at most 5 MB, a video or audio 16 MB.
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

// family: what the message said the file is; Graph must agree, so a "photo" is never stored from audio bytes.
export type FetchMedia = { graphUrl: string; token: string; mediaId: string; family: MediaFamily; fetch: typeof fetch; downloadMs?: number };

// The download url may only point at Meta's CDN over https, or at the stand-in's own origin (verify): the token goes
// with it.
const downloadUrl = (raw: unknown, graphUrl: string): string | null => {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (url.origin === new URL(graphUrl).origin) return url.href;
    return url.protocol === 'https:' && (url.hostname === 'fbsbx.com' || url.hostname.endsWith('.fbsbx.com')) ? url.href : null;
  } catch {
    return null;
  }
};

// One photo's, video's or voice note's bytes: Graph gives a short-lived url for the media id, and the url gives the bytes, both
// with the line's token. Throws with a reason, never with the token.
export const fetchMedia = async ({ graphUrl, token, mediaId, family, fetch: fetchImpl, downloadMs = 30_000 }: FetchMedia): Promise<{ bytes: Uint8Array; mimeType: string }> => {
  const auth = { Authorization: `Bearer ${token}` };
  // Both calls leave room in the route's 60 s for the upload and the reply.
  const info = await fetchImpl(`${graphUrl}/${mediaId}`, { headers: auth, signal: AbortSignal.timeout(10_000) });
  if (!info.ok) throw new Error(`WhatsApp media lookup answered ${info.status}`);
  const meta: unknown = await info.json();
  const url = downloadUrl(isRecord(meta) ? meta.url : null, graphUrl);
  const mimeType = isRecord(meta) && typeof meta.mime_type === 'string' && MIME.test(meta.mime_type) && familyOf(meta.mime_type) === family ? meta.mime_type : null;
  const size = isRecord(meta) && typeof meta.file_size === 'number' ? meta.file_size : null;
  if (!url || !mimeType) throw new Error('WhatsApp media lookup gave no usable url or type');
  if (size !== null && size > MAX_MEDIA_BYTES) throw new Error(`WhatsApp media is ${size} bytes, over the cap`);
  const file = await fetchImpl(url, { headers: auth, signal: AbortSignal.timeout(downloadMs) });
  if (!file.ok) throw new Error(`WhatsApp media download answered ${file.status}`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_MEDIA_BYTES) throw new Error(`WhatsApp media download has ${bytes.length} bytes`);
  return { bytes, mimeType };
};
