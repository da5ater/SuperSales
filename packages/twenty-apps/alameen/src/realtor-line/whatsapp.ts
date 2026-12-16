import { createHmac, timingSafeEqual } from 'node:crypto';

// The WhatsApp Cloud API boundary of the realtor line (B18, #90): Meta's signature, its webhook body, its
// challenge and one text send. Everything Meta sends is parsed here; nothing after trusts it less.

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

// sentAt: when WhatsApp says the realtor sent it (its `timestamp`, epoch seconds), null when missing; a draft's
// messages are folded in this order, since webhooks can arrive out of it.
export type InboundText = { phoneNumberId: string; id: string; from: string; text: string; sentAt: Date | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// The text messages of a webhook body; statuses, media and anything malformed are dropped.
export const parseInbound = (body: unknown): InboundText[] =>
  list(isRecord(body) ? body.entry : null).flatMap((entry) =>
    list(isRecord(entry) ? entry.changes : null).flatMap((change) => {
      const value = isRecord(change) && change.field === 'messages' && isRecord(change.value) ? change.value : null;
      const phoneNumberId = value && isRecord(value.metadata) ? value.metadata.phone_number_id : null;
      if (typeof phoneNumberId !== 'string' || !/^\d{1,30}$/.test(phoneNumberId)) return [];
      return list(value?.messages).flatMap((message) => {
        if (!isRecord(message) || message.type !== 'text' || !isRecord(message.text)) return [];
        const { id, from } = message;
        const text = message.text.body;
        if (typeof id !== 'string' || !/^[\w.=:+/-]{1,200}$/.test(id)) return [];
        if (typeof from !== 'string' || !/^\d{6,15}$/.test(from)) return [];
        if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return [];
        const seconds = typeof message.timestamp === 'string' && /^\d{1,12}$/.test(message.timestamp) ? Number(message.timestamp) : null;
        return [{ phoneNumberId, id, from, text: text.trim(), sentAt: seconds === null ? null : new Date(seconds * 1000) }];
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
