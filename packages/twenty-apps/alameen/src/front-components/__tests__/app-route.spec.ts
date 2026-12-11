import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { callRoute, refreshAccessToken } from 'src/front-components/app-route';

type Host = { requestAccessTokenRefresh?: () => Promise<string> };
const setHost = (host: Host | undefined) => {
  (globalThis as { frontComponentHostCommunicationApi?: Host }).frontComponentHostCommunicationApi = host;
};
const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

describe('callRoute', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.TWENTY_API_URL = 'http://api.test';
    process.env.TWENTY_APP_ACCESS_TOKEN = 'old';
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    fetchMock.mockReset();
    setHost(undefined);
    vi.unstubAllGlobals();
  });

  const tokensSent = () => fetchMock.mock.calls.map(([, init]) => (init as RequestInit & { headers: Record<string, string> }).headers.Authorization);

  it('sends the app token to the route and returns its JSON', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { ok: true }));
    await expect(callRoute('/decisions', {})).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.test/s/decisions');
    expect(tokensSent()).toEqual(['Bearer old']);
  });

  it('on a 401 asks the host for a new token, stores it and sends once more with it', async () => {
    const refresh = vi.fn().mockResolvedValue('new');
    setHost({ requestAccessTokenRefresh: refresh });
    fetchMock.mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(200, { cards: [] }));

    await expect(callRoute('/new-listings', {})).resolves.toEqual({ cards: [] });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(process.env.TWENTY_APP_ACCESS_TOKEN).toBe('new');
    expect(tokensSent()).toEqual(['Bearer old', 'Bearer new']);
  });

  // Twenty's route trigger answers an expired token with this 500 today (#122).
  it('also renews on the 500 that says the token has expired, and sends once more', async () => {
    const refresh = vi.fn().mockResolvedValue('new');
    setHost({ requestAccessTokenRefresh: refresh });
    fetchMock.mockResolvedValueOnce(new Response('"Token has expired."', { status: 500 })).mockResolvedValueOnce(answer(200, { cards: [] }));

    await expect(callRoute('/new-listings', {})).resolves.toEqual({ cards: [] });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(tokensSent()).toEqual(['Bearer old', 'Bearer new']);
  });

  it('does not renew on any other 500: the error surfaces', async () => {
    const refresh = vi.fn();
    setHost({ requestAccessTokenRefresh: refresh });
    fetchMock.mockResolvedValue(new Response('"boom"', { status: 500 }));
    await expect(callRoute('/new-listings', {})).rejects.toThrow('500');
    expect(refresh).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tries only once more: a second 401 is an error', async () => {
    setHost({ requestAccessTokenRefresh: vi.fn().mockResolvedValue('new') });
    fetchMock.mockResolvedValue(answer(401));
    await expect(callRoute('/decisions', {})).rejects.toThrow('401');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails with the 401 when the host cannot renew the token', async () => {
    setHost(undefined);
    fetchMock.mockResolvedValue(answer(401));
    await expect(callRoute('/decisions', {})).rejects.toThrow('401');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not ask for a new token on other errors', async () => {
    const refresh = vi.fn();
    setHost({ requestAccessTokenRefresh: refresh });
    fetchMock.mockResolvedValue(answer(500));
    await expect(callRoute('/decisions', {})).rejects.toThrow('500');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shares one refresh between calls that meet a 401 together', async () => {
    let release: (token: string) => void = () => {};
    const refresh = vi.fn(() => new Promise<string>((resolve) => (release = resolve)));
    setHost({ requestAccessTokenRefresh: refresh });
    const first = refreshAccessToken();
    const second = refreshAccessToken();
    release('shared');
    await expect(Promise.all([first, second])).resolves.toEqual(['shared', 'shared']);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('answers null when the refresh fails or gives an empty token', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setHost({ requestAccessTokenRefresh: vi.fn().mockRejectedValue(new Error('no')) });
    await expect(refreshAccessToken()).resolves.toBeNull();
    setHost({ requestAccessTokenRefresh: vi.fn().mockResolvedValue('') });
    await expect(refreshAccessToken()).resolves.toBeNull();
    expect(process.env.TWENTY_APP_ACCESS_TOKEN).toBe('old');
  });
});
