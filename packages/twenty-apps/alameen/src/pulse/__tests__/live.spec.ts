import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { backoffMs, dataOfEvents, listenToObject } from 'src/pulse/live';

describe('dataOfEvents', () => {
  it('returns the data of each whole event and keeps the unfinished tail', () => {
    const { events, rest } = dataOfEvents('event: next\ndata: {"a":1}\n\n: keepalive\n\nevent: next\ndata: {"b":2}\n\nevent: next\ndata: {"c"');
    expect(events).toEqual(['{"a":1}', '{"b":2}']);
    expect(rest).toBe('event: next\ndata: {"c"');
  });

  it('handles CRLF and an event split across chunks', () => {
    const first = dataOfEvents('event: next\r\ndata: {"x":');
    expect(first.events).toEqual([]);
    expect(dataOfEvents(`${first.rest}1}\r\n\r\n`).events).toEqual(['{"x":1}']);
  });
});

describe('backoffMs', () => {
  it('doubles from 2 s and stops at 30 s', () => {
    expect([1, 2, 3, 4, 5, 6, 50].map(backoffMs)).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });
});

describe('listenToObject', () => {
  const fetchMock = vi.fn();
  const options = (extra: Partial<Parameters<typeof listenToObject>[0]> = {}) => ({
    url: 'http://api.test/metadata',
    authorization: () => 'Bearer t',
    refresh: async () => null,
    objectNames: ['listing', 'listingSeen'],
    onEvent: vi.fn(),
    onConnected: vi.fn(),
    ...extra,
  });
  const signals = () => fetchMock.mock.calls.map(([, init]) => (init as RequestInit).signal as AbortSignal);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it('cancels an attempt that failed, and waits longer after each failure, warning once for the streak', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockResolvedValue(new Response('', { status: 503 }));
    const stop = listenToObject(options());

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals()[0].aborted).toBe(true);

    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('asks for a new token on a 401 and sends again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let token = 'old';
    const refresh = vi.fn(async () => ((token = 'new'), token));
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    const stop = listenToObject(options({ authorization: () => `Bearer ${token}`, refresh }));
    await vi.advanceTimersByTimeAsync(0);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.map(([, init]) => (init as { headers: Record<string, string> }).headers.Authorization).slice(0, 2)).toEqual(['Bearer old', 'Bearer new']);
    stop();
  });

  it('also renews on the 500 that says the token has expired (#122)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let token = 'old';
    const refresh = vi.fn(async () => ((token = 'new'), token));
    fetchMock.mockResolvedValue(new Response('"Token has expired."', { status: 500 }));
    const stop = listenToObject(options({ authorization: () => `Bearer ${token}`, refresh }));
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not renew on any other 500', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refresh = vi.fn();
    fetchMock.mockResolvedValue(new Response('"boom"', { status: 500 }));
    const stop = listenToObject(options({ refresh }));
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).not.toHaveBeenCalled();
    stop();
  });

  it('stops everything, the open request included, when told to stop', async () => {
    const stream = new ReadableStream<Uint8Array>({ start() {} });
    fetchMock.mockResolvedValue(new Response(stream, { status: 200 }));
    const stop = listenToObject(options());
    await vi.advanceTimersByTimeAsync(0);
    expect(signals()[0].aborted).toBe(false);

    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signals()[0].aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('registers each object on the stream, then starts the backoff over after a good connect', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onConnected = vi.fn();
    const encoder = new TextEncoder();
    let attempt = 0;
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
      if (init.body.includes('addQueryToEventStream')) return new Response(JSON.stringify({ data: { addQueryToEventStream: true } }), { status: 200 });
      attempt += 1;
      if (attempt <= 2) return new Response('', { status: 503 });
      // The third attempt connects (its first payload is empty), then the stream closes.
      return new Response(new ReadableStream({ start: (controller) => { controller.enqueue(encoder.encode('event: next\ndata: {"data":{}}\n\n')); controller.close(); } }), { status: 200 });
    });
    const stop = listenToObject(options({ onConnected }));

    await vi.advanceTimersByTimeAsync(2000 + 4000);
    expect(onConnected).toHaveBeenCalledTimes(1);
    const added = fetchMock.mock.calls.filter(([, init]) => (init as { body: string }).body.includes('addQueryToEventStream'));
    expect(added.map(([, init]) => JSON.parse((init as { body: string }).body).variables.input.operationSignature.objectNameSingular)).toEqual(['listing', 'listingSeen']);

    // After the connect the wait is 2 s again, not 8 s, and a new streak warns again.
    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
    expect(warn).toHaveBeenCalledTimes(1);
    stop();
  });
});
