import { describe, expect, it } from 'vitest';

import { pageFeed } from 'src/connections/page-feed';

const env = { FB_PAGE_ID: '123', FB_COMMENTS_APP_ID: '456', FB_COMMENTS_USER_TOKEN: 'user-secret', FB_GRAPH_URL: 'http://graph.test' };
const selected = { pageId: '123', appId: '456' };
const grants = ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content'];
const fakeGraph = (overrides: Record<string, unknown> = {}) => {
  const calls: { path: string; auth: string | null; body: string; method?: string }[] = [];
  let subscribed = false;
  const impl: typeof fetch = async (url, init) => {
    const path = String(url).replace('http://graph.test/v26.0/', '');
    const body = String(init?.body ?? '');
    calls.push({ path, auth: new Headers(init?.headers).get('Authorization'), body, method: init?.method });
    const answers: Record<string, unknown> = {
      'app?fields=id': { id: '456' },
      'me/permissions': { data: grants.map((permission) => ({ permission, status: 'granted' })) },
      'me/accounts?fields=id,tasks&limit=100': { data: [{ id: '999', tasks: ['MODERATE'] }, { id: '123', tasks: ['MANAGE'] }] },
      '123?fields=access_token': { access_token: 'page-secret' },
      'me?fields=id': { id: '123' },
      '123/subscribed_apps?fields=id,subscribed_fields&limit=100': {
        data: [{ id: '999', subscribed_fields: ['feed'] }, { id: '456', subscribed_fields: subscribed ? ['messages', 'feed'] : ['messages'] }],
      },
      '123/subscribed_apps': { success: true },
      ...overrides,
    };
    if (init?.method === 'POST') subscribed = true;
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return Response.json(answer ?? {}, { status: answer ? 200 : 404 });
  };
  return { impl, calls, writes: () => calls.filter((call) => call.method === 'POST') };
};

describe('selected Page feed', () => {
  it('does not ask for posting, Messenger or reply scopes to subscribe. Only writes to the selected Page and preserves existing fields', async () => {
    const { impl, calls, writes } = fakeGraph();
    const available = await pageFeed(env, undefined, impl);
    expect(available).toEqual({ ...selected, state: 'available', replyMissing: ['pages_manage_engagement', 'MODERATE'] });
    expect(writes()).toHaveLength(0);
    expect(await pageFeed(env, selected, impl)).toEqual({ ...available, state: 'subscribed' });
    expect(await pageFeed(env, selected, impl)).toEqual({ ...available, state: 'subscribed' });
    expect(writes()).toEqual([{ path: '123/subscribed_apps', auth: 'Bearer page-secret', method: 'POST', body: 'subscribed_fields=messages%2Cfeed' }]);
    for (const call of calls) {
      expect(call.path + call.body).not.toContain('secret');
      expect(call.auth).toBe(call.path === 'me?fields=id' || call.path.includes('subscribed_apps') ? 'Bearer page-secret' : 'Bearer user-secret');
    }
  });

  it('checks task access independently of granted reply permission', async () => {
    const { impl } = fakeGraph({
      'me/permissions': { data: [...grants, 'pages_manage_engagement'].map((permission) => ({ permission, status: 'granted' })) },
    });
    expect(await pageFeed(env, undefined, impl)).toMatchObject({ state: 'available', replyMissing: ['MODERATE'] });
  });

  it('keeps reading when reply access alone is revoked on a fully managed Page', async () => {
    const permissions = [...grants, 'pages_manage_engagement'].map((permission) => ({ permission, status: 'granted' }));
    const { impl, writes } = fakeGraph({
      'me/permissions': { data: permissions },
      'me/accounts?fields=id,tasks&limit=100': { data: [{ id: '123', tasks: ['PROFILE_PLUS_FULL_CONTROL'] }] },
    });
    expect(await pageFeed(env, selected, impl)).toMatchObject({ state: 'subscribed', replyMissing: [] });
    permissions.push({ permission: 'pages_manage_engagement', status: 'declined' });
    expect(await pageFeed(env, undefined, impl)).toMatchObject({ state: 'subscribed', replyMissing: ['pages_manage_engagement'] });
    expect(writes()).toHaveLength(1);
  });

  it('has no provider calls with missing credentials, an invalid path or a stale selection', async () => {
    const { impl, calls } = fakeGraph();
    expect((await pageFeed({}, selected, impl)).state).toBe('missing');
    for (const FB_PAGE_ID of ['456', '../me']) expect((await pageFeed({ ...env, FB_PAGE_ID }, selected, impl)).state).toBe('reconnect');
    expect(calls).toHaveLength(0);
  });

  it('names only the missing setting without calling Graph', async () => {
    const { impl, calls } = fakeGraph();
    const result = await pageFeed({ ...env, FB_COMMENTS_USER_TOKEN: ' ' }, undefined, impl);
    expect(result).toMatchObject({ state: 'missing', detail: expect.stringContaining('FB_COMMENTS_USER_TOKEN') });
    expect(JSON.stringify(result)).not.toContain('FB_PAGE_ID');
    expect(calls).toHaveLength(0);
  });

  it('withdraws confirmation on revocation and recovers without subscribing again', async () => {
    const permissions = grants.map((permission) => ({ permission, status: 'granted' }));
    const { impl, writes } = fakeGraph({ 'me/permissions': { data: permissions } });
    expect((await pageFeed(env, selected, impl)).state).toBe('subscribed');
    permissions[0].status = 'expired';
    expect(await pageFeed(env, undefined, impl)).toMatchObject({ state: 'reconnect', detail: expect.stringContaining(grants[0]) });
    permissions[0].status = 'granted';
    expect((await pageFeed(env, undefined, impl)).state).toBe('subscribed');
    expect(writes()).toHaveLength(1);
  });

  it('distinguishes rejected credentials from a temporary failure without leaking provider errors', async () => {
    const denied = fakeGraph({ 'me?fields=id': { error: { code: 190, message: 'page-secret' } } });
    const offline = fakeGraph({ 'me?fields=id': new Error('page-secret') });
    const result = await pageFeed(env, selected, denied.impl);
    expect(result).toMatchObject({ state: 'reconnect', detail: expect.stringContaining('جدّد') });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(await pageFeed(env, selected, offline.impl)).toMatchObject({ state: 'reconnect', retryOnly: true });
    expect([...denied.writes(), ...offline.writes()]).toHaveLength(0);
  });

  it.each(grants)('blocks subscription for a declined %s', async (denied) => {
    const { impl, writes } = fakeGraph({
      'me/permissions': { data: grants.map((permission) => ({ permission, status: permission === denied ? 'declined' : 'granted' })) },
    });
    const result = await pageFeed(env, selected, impl);
    expect(result.state).toBe('reconnect');
    expect(JSON.stringify(result)).toContain(denied);
    expect(writes()).toHaveLength(0);
  });

  it.each([
    { 'app?fields=id': { id: '999' } },
    { 'me/permissions': { data: [...grants.map((permission) => ({ permission, status: 'granted' })), { permission: grants[0], status: 'declined' }] } },
    { 'me/accounts?fields=id,tasks&limit=100': { data: [{ id: '123', tasks: ['MANAGE'] }, { id: '123', tasks: [] }] } },
    { 'me/permissions': { error: { message: 'user-secret' } } },
    { 'me/accounts?fields=id,tasks&limit=100': { data: [{ id: '999', tasks: ['MANAGE'] }] } },
    { 'me/accounts?fields=id,tasks&limit=100': { data: [{ id: '123', tasks: ['MODERATE'] }] } },
    { 'me?fields=id': { id: '999' } },
    { 'me?fields=id': new Error('page-secret') },
    { '123/subscribed_apps?fields=id,subscribed_fields&limit=100': { data: [], paging: { next: 'https://other.test' } } },
    { '123/subscribed_apps?fields=id,subscribed_fields&limit=100': { data: [{ id: '456' }] } },
  ])('fails closed on mismatched, revoked or incomplete provider evidence %#', async (overrides) => {
    const { impl, writes } = fakeGraph(overrides);
    const result = await pageFeed(env, selected, impl);
    expect(result.state).toBe('reconnect');
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(writes()).toHaveLength(0);
  });

  it.each([
    [{ subscribed_fields: ['messages'] }],
    [{ id: 456, subscribed_fields: ['messages'] }],
    [{ id: 'unknown', subscribed_fields: [] }],
    [{ id: '456', subscribed_fields: ['feed'] }, { id: '456', subscribed_fields: ['messages'] }],
    [{ id: '456', subscribed_fields: ['messages'] }, { id: '456', subscribed_fields: ['feed'] }],
    [{ id: '456', subscribed_fields: ['feed'] }, { id: '999', subscribed_fields: [null] }],
  ].map((data) => ({ data })))('rejects ambiguous subscription rows before preview or write %#', async (list) => {
    const { impl, writes } = fakeGraph({ '123/subscribed_apps?fields=id,subscribed_fields&limit=100': list });
    expect((await pageFeed(env, undefined, impl)).state).toBe('reconnect');
    expect((await pageFeed(env, selected, impl)).state).toBe('reconnect');
    expect(writes()).toHaveLength(0);
  });

  it('does not report success on an unconfirmed write', async () => {
    const { impl, writes } = fakeGraph({ '123/subscribed_apps?fields=id,subscribed_fields&limit=100': { data: [] } });
    expect((await pageFeed(env, selected, impl)).state).toBe('reconnect');
    expect(writes()).toHaveLength(1);
  });
});
