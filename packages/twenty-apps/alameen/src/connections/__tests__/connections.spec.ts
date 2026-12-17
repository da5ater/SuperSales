import { describe, expect, it } from 'vitest';

import { aiConnection, aiSettings, metaConnection, readAiForm, viviaConnection } from 'src/connections/connections';
import { checkAi, checkMeta } from 'src/connections/io';

const NOW = new Date('2026-12-17T10:00:00Z');
const inDays = (days: number) => Math.floor(NOW.getTime() / 1000) + days * 86_400;
const SCOPES = ['pages_manage_posts', 'pages_read_engagement', 'pages_show_list'];

describe('metaConnection', () => {
  it('should read a valid token that never expires as connected', () => {
    expect(metaConnection({ kind: 'token', info: { is_valid: true, expires_at: 0, scopes: SCOPES } }, NOW)).toEqual({
      account: 'meta',
      state: 'connected',
      daysLeft: null,
      detail: 'توكن الصفحة مبيخلصش',
    });
  });

  it('should count the days left when the token ends within two weeks', () => {
    const connection = metaConnection({ kind: 'token', info: { is_valid: true, expires_at: inDays(5), scopes: SCOPES } }, NOW);
    expect(connection).toMatchObject({ state: 'expiring', daysLeft: 5 });
  });

  it('should show a far end date as connected with its days', () => {
    expect(metaConnection({ kind: 'token', info: { is_valid: true, expires_at: inDays(50), scopes: SCOPES } }, NOW)).toMatchObject({ state: 'connected', daysLeft: 50 });
  });

  it('should ask to reconnect when the token is invalid, past its end or lacks a scope', () => {
    expect(metaConnection({ kind: 'token', info: { is_valid: false, error: { message: 'Session has expired' } } }, NOW)).toMatchObject({
      state: 'reconnect',
      detail: 'فيسبوك رفض التوكن: Session has expired',
    });
    expect(metaConnection({ kind: 'token', info: { is_valid: true, expires_at: inDays(-1), scopes: SCOPES } }, NOW).state).toBe('reconnect');
    expect(metaConnection({ kind: 'token', info: { is_valid: true, expires_at: 0, scopes: ['pages_manage_posts'] } }, NOW)).toMatchObject({
      state: 'reconnect',
      detail: 'التوكن ناقصه صلاحية: pages_read_engagement',
    });
  });

  it('should tell missing, refused and unreachable apart', () => {
    expect(metaConnection({ kind: 'missing' }, NOW).state).toBe('missing');
    expect(metaConnection({ kind: 'readsPage' }, NOW).state).toBe('connected');
    expect(metaConnection({ kind: 'refused', message: 'bad' }, NOW)).toMatchObject({ state: 'reconnect', detail: 'فيسبوك رفض التوكن: bad' });
    expect(metaConnection({ kind: 'unreachable', message: 'timeout' }, NOW)).toMatchObject({ state: 'reconnect', detail: 'مش قادر أوصل لفيسبوك: timeout' });
  });
});

describe('ai', () => {
  it('should need all three variables', () => {
    expect(aiSettings({ AI_BASE_URL: 'https://x/v1/', AI_API_KEY: 'k', AI_MODEL: 'm' })).toEqual({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm' });
    expect(aiSettings({ AI_BASE_URL: 'https://x/v1', AI_API_KEY: ' ', AI_MODEL: 'm' })).toBeNull();
    expect(aiConnection({ kind: 'missing' }).state).toBe('missing');
    expect(aiConnection({ kind: 'ok' }).state).toBe('connected');
    expect(aiConnection({ kind: 'refused', message: 'Incorrect API key' })).toMatchObject({ state: 'reconnect', detail: 'الخدمة رفضت المفتاح: Incorrect API key' });
  });

  it('should refuse a form with an empty field or an address that is not http', () => {
    expect(readAiForm({ baseUrl: ' https://api.example.com/v1/ ', apiKey: ' k ', model: 'm' })).toEqual({ settings: { baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm' } });
    expect(readAiForm({ baseUrl: 'https://api.example.com/v1', apiKey: '', model: 'm' })).toEqual({ reason: 'اكتب العنوان والمفتاح واسم الموديل' });
    expect(readAiForm({ baseUrl: 'api.example.com', apiKey: 'k', model: 'm' })).toEqual({ reason: 'العنوان لازم يبدأ بـ https://' });
    expect(readAiForm(null)).toEqual({ reason: 'اكتب العنوان والمفتاح واسم الموديل' });
  });

  it('should keep Vivia for later', () => {
    expect(viviaConnection().state).toBe('later');
  });
});

type Call = { url: string; init?: RequestInit };
const fakeFetch = (answer: (url: string) => { status: number; body: unknown } | Error) => {
  const calls: Call[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const got = answer(url);
    if (got instanceof Error) throw got;
    return new Response(JSON.stringify(got.body), { status: got.status });
  }) as unknown as typeof fetch;
  return { impl, calls };
};

const PAGE_ENV = { FB_PAGE_ID: '1234', FB_PAGE_TOKEN: 'page-token', FB_GRAPH_URL: 'http://graph.test' };

describe('checkMeta', () => {
  it('should ask debug_token about the page token itself', async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 200, body: { data: { is_valid: true, expires_at: 0, scopes: SCOPES } } }));
    expect(await checkMeta(PAGE_ENV, impl)).toEqual({ kind: 'token', info: { is_valid: true, expires_at: 0, scopes: SCOPES } });
    expect(calls[0].url).toBe('http://graph.test/v26.0/debug_token?input_token=page-token&access_token=page-token');
  });

  it('should fall back to reading the page when debug_token is refused', async () => {
    const pageReads = fakeFetch((url) => (url.includes('debug_token') ? { status: 400, body: { error: { message: 'no' } } } : { status: 200, body: { id: '1234' } }));
    expect(await checkMeta(PAGE_ENV, pageReads.impl)).toEqual({ kind: 'readsPage' });
    expect(pageReads.calls[1].url).toBe('http://graph.test/v26.0/1234?fields=id&access_token=page-token');
    const refused = fakeFetch(() => ({ status: 400, body: { error: { message: 'Error validating access token', code: 190 } } }));
    expect(await checkMeta(PAGE_ENV, refused.impl)).toEqual({ kind: 'refused', message: 'Error validating access token' });
  });

  it('should not call Meta when nothing is set, and say when it is unreachable', async () => {
    const none = fakeFetch(() => ({ status: 200, body: {} }));
    expect(await checkMeta({}, none.impl)).toEqual({ kind: 'missing' });
    expect(none.calls).toHaveLength(0);
    const down = fakeFetch(() => new Error('connect ECONNREFUSED'));
    expect(await checkMeta(PAGE_ENV, down.impl)).toEqual({ kind: 'unreachable', message: 'connect ECONNREFUSED' });
  });
});

describe('checkAi', () => {
  const settings = { baseUrl: 'http://ai.test/v1', apiKey: 'sk-test', model: 'tiny' };

  it('should send one short chat completion with the key, without max_tokens', async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 200, body: { choices: [{ message: { content: 'p' } }] } }));
    expect(await checkAi(settings, impl)).toEqual({ kind: 'ok' });
    expect(calls[0].url).toBe('http://ai.test/v1/chat/completions');
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer sk-test');
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent).toMatchObject({ model: 'tiny' });
    expect(sent).not.toHaveProperty('max_tokens');
  });

  it('should carry the provider words on a refusal and skip the call when unset', async () => {
    const { impl } = fakeFetch(() => ({ status: 401, body: { error: { message: 'Incorrect API key provided: sk-proj-****abcd. Find yours at x' } } }));
    expect(await checkAi(settings, impl)).toEqual({ kind: 'refused', message: 'Incorrect API key provided: … Find yours at x' });
    const none = fakeFetch(() => ({ status: 200, body: {} }));
    expect(await checkAi(null, none.impl)).toEqual({ kind: 'missing' });
    expect(none.calls).toHaveLength(0);
  });

  it('should read a rate limit or an outage as unreachable, not a refused key', async () => {
    for (const status of [429, 503]) {
      const { impl } = fakeFetch(() => ({ status, body: { error: { message: 'busy' } } }));
      expect(await checkAi(settings, impl)).toEqual({ kind: 'unreachable', message: 'busy' });
    }
  });
});

describe('the fixes from review', () => {
  it('should not ask to reconnect a token whose answer names no scopes', () => {
    expect(metaConnection({ kind: 'token', info: { is_valid: true, expires_at: 0 } }, NOW).state).toBe('connected');
    expect(metaConnection({ kind: 'token', info: { is_valid: true, expires_at: 0, scopes: [] } }, NOW).state).toBe('connected');
  });

  it('should show a key that was not tried for this caller as set', () => {
    expect(aiConnection({ kind: 'unchecked' })).toMatchObject({ state: 'connected', detail: 'متسجل، وصاحب الحساب بيتأكد إنه شغال' });
  });

  it('should cut a long provider message', async () => {
    const { impl } = fakeFetch(() => ({ status: 400, body: { error: { message: 'x'.repeat(500) } } }));
    const check = await checkAi({ baseUrl: 'http://ai.test/v1', apiKey: 'k', model: 'm' }, impl);
    expect(check.kind === 'refused' && check.message.length).toBe(160);
  });
});
