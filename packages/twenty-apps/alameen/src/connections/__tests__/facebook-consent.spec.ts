import { afterEach, describe, expect, it, vi } from 'vitest';

import { facebookAction, facebookReturn } from 'src/connections/facebook-consent';
import { pageGrant, pageUser } from 'src/connections/facebook-grant';
import { pageFeed, READ } from 'src/connections/page-feed';

const caller = (userWorkspaceId: string) => 'a.' + Buffer.from(JSON.stringify({ userWorkspaceId })).toString('base64url') + '.b';
const origin = 'http://127.0.0.1:9088';
const page = { id: '123', name: 'صفحة المكتب' };

const fixture = () => {
  const env: Record<string, string> = {
    TWENTY_APP_ACCESS_TOKEN: caller('operator'), APPLICATION_ID: 'installation',
    FB_PAGE_ID: page.id, FB_COMMENTS_APP_ID: '456', FB_COMMENTS_APP_SECRET: 'private-key',
    FB_COMMENTS_REDIRECT_URI: 'http://localhost:3222/s/facebook-return',
    TEST_CONNECTION_ORIGIN: origin, FB_GRAPH_URL: origin,
  };
  env.FB_COMMENTS_USER_TOKEN = pageGrant(env, 'previous');
  let row: Record<string, unknown> | undefined;
  let saves = 0;
  const api = {
    readWhereIn: async <T>() => (row ? [{ ...row }] : []) as T[],
    createMany: async (_name: string, _plural: string, rows: readonly Record<string, unknown>[]) => {
      row = rows[0];
      return 1;
    },
    updateByValue: async <T>(_name: string, _plural: string, changes: readonly { value: T }[], data: (v: T) => object, guard = '') => {
      if (!row || !guard.includes(JSON.stringify(row.sealedConsent))) return 0;
      row = { ...row, ...data(changes[0].value) };
      return 1;
    },
    metadata: async <T>(_query: string, vars?: Record<string, unknown>) => {
      saves++;
      env[String(vars?.k)] = String(vars?.v);
      return { updateOneApplicationVariable: true } as T;
    },
  };
  const userToken = 'private-user';
  const permissions = READ.map((permission) => ({ permission, status: 'granted' }));
  const pages = [{ ...page, tasks: ['MANAGE'] }, { id: '999', name: 'other', tasks: ['MANAGE'] }];
  const graph = vi.fn(async (url: string, init: RequestInit) => {
    expect(url.startsWith(origin + '/v26.0/')).toBe(true);
    expect(init.redirect).toBe('error');
    const path = url.slice(origin.length + 7);
    if (path === 'oauth/access_token') {
      expect(init.method).toBe('POST');
      expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
        client_id: '456', client_secret: 'local-facebook-only', redirect_uri: env.FB_COMMENTS_REDIRECT_URI, code: 'private-code', application: 'installation',
      });
      return Response.json({ access_token: userToken });
    }
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer ' +
      (path === 'me?fields=id' || path.startsWith('123/subscribed_apps') ? 'private-page' : userToken));
    const responses: Record<string, unknown> = {
      'me/accounts?fields=id,name,tasks&limit=100': { data: pages },
      'app?fields=id': { id: '456' },
      'me/permissions': { data: permissions },
      'me/accounts?fields=id,tasks&limit=100': { data: pages },
      '123?fields=access_token': { access_token: 'private-page' },
      'me?fields=id': { id: page.id },
      '123/subscribed_apps?fields=id,subscribed_fields&limit=100': { data: [{ id: '456', subscribed_fields: ['feed'] }] },
    };
    return Response.json(responses[path]);
  });
  vi.stubGlobal('fetch', graph);
  const run = (action: string, challenge?: string, pageId?: string) =>
    facebookAction(api, env, { action: 'facebook-' + action, challenge, pageId });
  const begin = (mode: 'local' | 'official', pageId = page.id) => facebookAction(api, env, { action: 'facebook-start', mode, pageId });
  const start = async () => {
    const result = await begin(env.TEST_CONNECTION_ORIGIN ? 'local' : 'official');
    if (!('challenge' in result)) throw new Error('Expected sign-in URL');
    expect(new URL(result.url).searchParams.get('state')).toBe(result.challenge);
    expect(JSON.stringify(result)).not.toContain('private-');
    return result;
  };
  const callback = (state: string, query: Record<string, string> = { code: 'private-code' }) => facebookReturn(api, env, { state, ...query });
  return { begin, start, run, env, callback, graph, permissions, pages, saves: () => saves, pending: () => JSON.stringify(row) };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Facebook Page sign-in', () => {
  it('names missing settings, refuses mixed configuration and offers official consent without a provider request', async () => {
    const { env, run, start, graph } = fixture();
    env.FB_GRAPH_URL = '';
    expect(await run('setup')).toMatchObject({ mode: 'missing' });
    env.TEST_CONNECTION_ORIGIN = '';
    expect(await run('setup')).toMatchObject({ mode: 'missing', message: expect.stringContaining('FB_COMMENTS_REDIRECT_URI') });
    env.FB_COMMENTS_REDIRECT_URI = 'https://office.example/s/facebook-return';
    expect(await run('setup')).toEqual({ mode: 'official', pageId: page.id });
    const url = new URL((await start()).url);
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v26.0/dialog/oauth');
    expect(url.searchParams.get('scope')).toBe(READ.join(','));
    expect(graph).not.toHaveBeenCalled();
  });

  it('requires a refresh if the displayed provider mode or office Page changed before sign-in', async () => {
    const { begin, env, graph, pending } = fixture();
    const refresh = { message: expect.stringContaining('اتأكد تاني') };
    expect(await begin('official')).toEqual(refresh);
    expect(await begin('local', '999')).toEqual(refresh);
    env.TEST_CONNECTION_ORIGIN = '';
    env.FB_GRAPH_URL = '';
    env.FB_COMMENTS_REDIRECT_URI = 'https://office.example/s/facebook-return';
    expect(await begin('local')).toEqual(refresh);
    expect(pending()).toBeUndefined();
    expect(graph).not.toHaveBeenCalled();
  });

  it('never replaces a manual, trial or official grant with a local grant', async () => {
    const { env, run, start, callback, saves, graph } = fixture();
    const { challenge } = await start();
    await callback(challenge);
    expect(await run('pages', challenge)).toEqual({ pages: [page] });
    graph.mockClear();
    const official = pageGrant({ ...env, FB_GRAPH_URL: '', TEST_CONNECTION_ORIGIN: '', FB_COMMENTS_REDIRECT_URI: 'https://office.example/s/facebook-return' }, 'official');
    for (const stored of ['manual', 'trial-' + 'a'.repeat(32), official]) {
      env.FB_COMMENTS_USER_TOKEN = stored;
      expect(await run('setup')).toMatchObject({ mode: 'missing' });
      expect(await run('start')).toMatchObject({ mode: 'missing' });
      expect(await run('confirm', challenge, page.id)).toMatchObject({ mode: 'missing' });
      expect(env.FB_COMMENTS_USER_TOKEN).toBe(stored);
    }
    expect(saves()).toBe(0);
    expect(graph).not.toHaveBeenCalled();
  });

  it('names denied access before asking for managed Pages', async () => {
    const { run, start, callback, permissions, graph, saves, env } = fixture();
    permissions[0].status = 'declined';
    const { challenge } = await start();
    await callback(challenge);
    expect(await run('pages', challenge)).toEqual({ message: expect.stringContaining('pages_show_list') });
    expect(graph.mock.calls.some(([url]) => url.includes('/me/accounts'))).toBe(false);
    expect(pageUser(env)).toBe('previous');
    expect(saves()).toBe(0);
  });

  it('persists one checked grant after confirmation, even on duplicate completion, and refuses it on a different host or Page', async () => {
    const { start, callback, run, pending, env, saves, graph } = fixture();
    const { challenge } = await start();
    await callback(challenge);
    await callback(challenge, { error: 'access_denied' });
    expect(await run('pages', challenge)).toEqual({ pages: [page] });
    expect(pending()).not.toContain('private-');
    expect(await run('confirm', challenge, '999')).toHaveProperty('message');
    expect(saves()).toBe(0);
    const confirm = () => run('confirm', challenge, page.id);
    const results = await Promise.all([confirm(), confirm()]);
    expect(results.filter((result) => 'done' in result)).toEqual([{ done: true, pageId: page.id }]);
    expect(JSON.stringify(results)).not.toContain('private-');
    expect(saves()).toBe(1);
    expect(env.FB_COMMENTS_USER_TOKEN).not.toContain('private-');
    expect(await pageFeed(env)).toMatchObject({ state: 'subscribed', pageId: page.id });
    graph.mockClear();
    expect(await pageFeed({ ...env, FB_GRAPH_URL: '' })).toMatchObject({ state: 'missing' });
    expect(pageUser({ ...env, FB_PAGE_ID: '999' })).toBeUndefined();
    expect(graph).not.toHaveBeenCalled();
  });

  it('rejects interrupted, cancelled, denied, expired and unrelated consent without touching the existing grant', async () => {
    const { start, callback, run, env, graph, saves } = fixture();
    const { challenge } = await start();
    expect(await run('pages', challenge)).toHaveProperty('message');
    env.TWENTY_APP_ACCESS_TOKEN = caller('stranger');
    expect(await run('cancel', challenge)).toHaveProperty('message');
    env.TWENTY_APP_ACCESS_TOKEN = caller('operator');
    env.APPLICATION_ID = 'other-workspace';
    await expect(callback(challenge)).rejects.toThrow();
    env.APPLICATION_ID = 'installation';
    expect(await run('cancel', challenge)).toEqual({ done: true });
    await callback(challenge);
    expect(await run('pages', challenge)).toHaveProperty('message');
    const denied = await start();
    await callback(denied.challenge, { error: 'access_denied' });
    expect(await run('pages', denied.challenge)).toHaveProperty('message');
    expect(await run('cancel', denied.challenge)).toEqual({ done: true });
    const expired = await start();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601000);
    await callback(expired.challenge);
    expect(await run('pages', expired.challenge)).toHaveProperty('message');
    expect(graph).not.toHaveBeenCalled();
    expect(saves()).toBe(0);
    expect(pageUser(env)).toBe('previous');
  });

  it('checks actual grants again before replacement and never offers another managed Page', async () => {
    const { start, callback, run, permissions, pages, saves, env } = fixture();
    const { challenge } = await start();
    await callback(challenge);
    await run('pages', challenge);
    permissions[0].status = 'declined';
    expect(await run('confirm', challenge, page.id)).toEqual({ message: expect.stringContaining(READ[0]) });
    const next = await start();
    await callback(next.challenge);
    permissions[0].status = 'granted';
    pages.shift();
    expect(await run('pages', next.challenge)).toHaveProperty('message');
    expect(saves()).toBe(0);
    expect(pageUser(env)).toBe('previous');
  });
});
