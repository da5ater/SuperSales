import { createHmac } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import verifyRoute from 'src/logic-functions/realtor-line-verify.logic-function';
import lineRoute from 'src/logic-functions/realtor-line.logic-function';
import { challengeAnswer, GRAPH, graphBase, parseInbound, verifySignature } from 'src/realtor-line/whatsapp';

const SECRET = 'test-app-secret';
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;
const BODY = JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '555' }, messages: [{ id: 'wamid.A1==', from: '201099990081', timestamp: '1797415200', type: 'text', text: { body: 'عندنا شقة؟' } }] } }] }],
});

describe('verifySignature', () => {
  it('takes only the exact bytes signed with the app secret', () => {
    expect(verifySignature(BODY, sign(BODY), SECRET)).toBe(true);
    expect(verifySignature(BODY, sign(BODY).toUpperCase().replace('SHA256=', 'sha256='), SECRET)).toBe(true);
    expect(verifySignature(`${BODY} `, sign(BODY), SECRET)).toBe(false);
    expect(verifySignature(BODY, sign(BODY, 'other'), SECRET)).toBe(false);
  });

  it('refuses everything with no secret, no body or a header of another shape', () => {
    expect(verifySignature(BODY, sign(BODY, ''), '')).toBe(false);
    expect(verifySignature(BODY, sign(BODY), undefined)).toBe(false);
    expect(verifySignature(undefined, sign(BODY), SECRET)).toBe(false);
    expect(verifySignature(BODY, undefined, SECRET)).toBe(false);
    expect(verifySignature(BODY, sign(BODY).slice(0, -2), SECRET)).toBe(false);
    expect(verifySignature(BODY, sign(BODY).replace('sha256=', 'sha1='), SECRET)).toBe(false);
  });
});

describe('parseInbound', () => {
  it('keeps text messages with their number id, id and sender', () => {
    expect(parseInbound(JSON.parse(BODY))).toEqual([
      { phoneNumberId: '555', id: 'wamid.A1==', from: '201099990081', text: 'عندنا شقة؟', sentAt: new Date('2026-12-16T10:00:00Z') },
    ]);
  });

  it('drops statuses, media and malformed messages', () => {
    const value = (messages: unknown[]) => ({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '555' }, messages } }] }] });
    expect(parseInbound(value([{ id: 'x', from: '201099990081', type: 'image', image: {} }]))).toEqual([]);
    expect(parseInbound(value([{ id: 'x', from: '+2010 99', type: 'text', text: { body: 'hi' } }]))).toEqual([]);
    expect(parseInbound(value([{ id: 'x y', from: '201099990081', type: 'text', text: { body: 'hi' } }]))).toEqual([]);
    expect(parseInbound(value([{ id: 'x', from: '201099990081', type: 'text', text: { body: '  ' } }]))).toEqual([]);
    expect(parseInbound({ entry: [{ changes: [{ field: 'statuses', value: {} }] }] })).toEqual([]);
    expect(parseInbound(null)).toEqual([]);
    // No timestamp, or not one: the message is kept, its time unknown.
    expect(parseInbound(value([{ id: 'x', from: '201099990081', timestamp: 'soon', type: 'text', text: { body: 'hi' } }]))[0].sentAt).toBeNull();
  });
});

describe('challengeAnswer', () => {
  const query = (token: string, challenge = '1158201444') => ({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': challenge });

  it('answers the challenge for our verify token only', () => {
    expect(challengeAnswer(query('tok'), 'tok')).toBe('1158201444');
    expect(challengeAnswer(query('nope'), 'tok')).toBe('');
    expect(challengeAnswer(query(''), '')).toBe('');
    expect(challengeAnswer(query('tok', '<script>'), 'tok')).toBe('');
  });
});

describe('graphBase', () => {
  it('is Meta when empty, and a stand-in only over https or on this machine', () => {
    expect(graphBase('')).toBe(GRAPH);
    expect(graphBase('http://127.0.0.1:4000/')).toBe('http://127.0.0.1:4000');
    expect(graphBase('https://graph.example.com/v21.0')).toBe('https://graph.example.com/v21.0');
    expect(graphBase('http://evil.example.com')).toBeNull();
    expect(graphBase('not a url')).toBeNull();
  });
});

describe('the routes', () => {
  afterEach(() => vi.unstubAllEnvs());

  const event = (rawBody: string | undefined, signature: string | undefined) =>
    ({ headers: { 'x-hub-signature-256': signature }, rawBody, body: null, queryStringParameters: {}, pathParameters: {}, isBase64Encoded: false, requestContext: { http: { method: 'POST', path: '/realtor-line' } }, userWorkspaceId: null }) as never;

  it('POST refuses a body that fails the signature before any request', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('WA_APP_SECRET', SECRET);
    expect(await lineRoute.config.handler(event(BODY, sign(BODY, 'forged')))).toEqual({ ok: false, answered: 0, skipped: 0 });
    expect(await lineRoute.config.handler(event(undefined, sign(BODY)))).toEqual({ ok: false, answered: 0, skipped: 0 });
    vi.stubEnv('WA_APP_SECRET', '');
    expect(await lineRoute.config.handler(event(BODY, sign(BODY, '')))).toEqual({ ok: false, answered: 0, skipped: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('GET answers the challenge for WA_VERIFY_TOKEN', async () => {
    vi.stubEnv('WA_VERIFY_TOKEN', 'tok');
    const get = (token: string) => verifyRoute.config.handler({ queryStringParameters: { 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '42' } } as never);
    expect(await get('tok')).toBe('42');
    expect(await get('bad')).toBe('');
  });
});
