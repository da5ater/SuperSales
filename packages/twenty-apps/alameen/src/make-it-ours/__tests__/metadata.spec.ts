import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApi } from 'src/jobs/api';
import { readSnapshot } from 'src/make-it-ours/metadata';

const missing = new Error('GraphQL metadata 200: [{"message":"Could not find flat entity in maps"}]');

describe('metadata immediately after a manifest migration', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reads the new objects after the workspace cache expires without replaying writes', async () => {
    vi.useFakeTimers();
    const api = createApi();
    const metadata = vi.spyOn(api, 'metadata').mockRejectedValueOnce(missing)
      .mockResolvedValueOnce({ objects: { edges: [] } }).mockResolvedValueOnce({ navigationMenuItems: [] });
    const snapshot = readSnapshot(api);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(metadata).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await snapshot).toEqual({ objects: [], widgets: [], menu: [] });
    expect(metadata.mock.calls[1]).toEqual(metadata.mock.calls[0]);
    expect(metadata.mock.calls.every(([query]) => !query.includes('mutation'))).toBe(true);
  });

  it('propagates a persistent missing object and refuses unrelated failures immediately', async () => {
    vi.useFakeTimers();
    const api = createApi();
    const metadata = vi.spyOn(api, 'metadata').mockRejectedValue(missing);
    const failure = expect(readSnapshot(api)).rejects.toBe(missing);
    await vi.runAllTimersAsync();
    await failure;
    expect(metadata).toHaveBeenCalledTimes(2);
    metadata.mockRejectedValue(new Error('GraphQL metadata 403'));
    await expect(readSnapshot(api)).rejects.toThrow('403');
    expect(metadata).toHaveBeenCalledTimes(3);
  });
});
