import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clampProgress, endStatus, JobStopped, jobRunId, runTracked, type TrackedJob } from 'src/running/track';

const job: TrackedJob = { ref: 'crm.matchNightly', module: 'crm', label: 'مطابقة', heartbeatSeconds: 30 };

// A jobRun table of one row, the way the tracker reaches it: create, restore, guarded update.
const fakeApi = ({ existing = false, failing = false } = {}) => {
  const state = { row: null as Record<string, unknown> | null, stopRequestedAt: null as string | null, writes: [] as Record<string, unknown>[], restored: 0 };
  if (existing) state.row = { startedAt: 'old' };
  const api = {
    createMany: vi.fn(async (_singular: string, _plural: string, rows: readonly Record<string, unknown>[]) => {
      if (failing) throw new Error('GraphQL graphql 500: down');
      if (state.row) throw new Error('A duplicate entry was detected');
      state.row = { ...rows[0] };
      return 1;
    }),
    gql: vi.fn(async (query: string, variables: Record<string, unknown> = {}) => {
      if (failing) throw new Error('GraphQL graphql 500: down');
      if (query.includes('restoreJobRuns')) {
        state.restored++;
        return { restoreJobRuns: [] };
      }
      const data = variables.data as Record<string, unknown>;
      const startedAt = /startedAt: \{ eq: "([^"]+)" \}/.exec(query)?.[1];
      if (!state.row || (startedAt && state.row.startedAt !== startedAt)) return { updateJobRuns: [] };
      state.row = { ...state.row, ...data };
      state.writes.push(data);
      return { updateJobRuns: [{ id: 'x', stopRequestedAt: state.stopRequestedAt }] };
    }),
  };
  return { api: api as never, state, calls: api };
};

describe('tracked runs', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-13T10:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('starts RUNNING, beats while it runs and ends DONE with its last step', async () => {
    const { api, state } = fakeApi();
    const done = runTracked(api, job, null, async (run) => {
      run.step('بطابق 1 من 3', 10);
      run.step('بطابق 2 من 3', 50);
      run.step('بطابق 3 من 3', 90);
      await vi.advanceTimersByTimeAsync(61_000);
      return { created: 3 };
    });

    expect(await done).toEqual({ created: 3 });
    expect(state.row).toMatchObject({ id: jobRunId('crm.matchNightly', null), jobKey: 'crm.matchNightly', status: 'DONE', step: 'بطابق 3 من 3', progress: 90, error: null });
    // The first step at once, the last one after a second, two beats in 61 s, then the end.
    const steps = state.writes.filter((write) => 'step' in write && !('status' in write)).map((write) => write.step);
    expect(steps).toEqual(['بطابق 1 من 3', 'بطابق 3 من 3']);
    expect(state.writes.filter((write) => Object.keys(write).join() === 'heartbeatAt')).toHaveLength(2);
  });

  it('overwrites the last run of the job, restoring its row first', async () => {
    const { api, state } = fakeApi({ existing: true });
    await runTracked(api, job, 'listing-1', async () => 'ok');

    expect(state.restored).toBe(1);
    expect(state.row).toMatchObject({ status: 'DONE', startedAt: '2026-12-13T10:00:00.000Z', stopRequestedAt: null });
    expect(jobRunId('posts.postUpload', 'listing-1')).not.toBe(jobRunId('posts.postUpload', 'listing-2'));
  });

  it('ends STOPPED when the job sees a stop between its units', async () => {
    const { api, state } = fakeApi();
    const units: number[] = [];
    const done = runTracked(api, job, null, async (run) => {
      for (const unit of [1, 2, 3, 4]) {
        run.throwIfStopped();
        units.push(unit);
        if (unit === 2) state.stopRequestedAt = '2026-12-13T10:00:20Z';
        await vi.advanceTimersByTimeAsync(31_000);
      }
    });

    expect(await done).toEqual({ stopped: true });
    expect(units).toEqual([1, 2]);
    expect(state.row).toMatchObject({ status: 'STOPPED' });
  });

  it('ends DONE when a stop came but the job never looked', async () => {
    const { api, state } = fakeApi();
    await runTracked(api, job, null, async () => {
      state.stopRequestedAt = '2026-12-13T10:00:20Z';
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(state.row).toMatchObject({ status: 'DONE' });
  });

  it('ends FAILED with the message and rethrows', async () => {
    const { api, state } = fakeApi();
    await expect(runTracked(api, job, null, async () => Promise.reject(new Error('Twenty refused')))).rejects.toThrow('Twenty refused');
    expect(state.row).toMatchObject({ status: 'FAILED', error: 'Twenty refused' });
  });

  it('never fails the job when its own writes fail', async () => {
    const { api } = fakeApi({ failing: true });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const done = runTracked(api, job, null, async (run) => {
      run.step('شغال');
      await vi.advanceTimersByTimeAsync(31_000);
      return 'finished';
    });
    expect(await done).toBe('finished');
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('writes nothing for an older run once a newer one took the row', async () => {
    const { api, state } = fakeApi();
    const done = runTracked(api, job, null, async () => {
      await vi.advanceTimersByTimeAsync(1);
      state.row = { ...state.row, startedAt: 'newer', status: 'RUNNING' };
      return 'ok';
    });
    await done;
    expect(state.row).toMatchObject({ startedAt: 'newer', status: 'RUNNING' });
  });
});

describe('run rules', () => {
  it('keeps progress whole and within 0..100', () => {
    expect([clampProgress(-5), clampProgress(42.6), clampProgress(130), clampProgress(null), clampProgress(Number.NaN)]).toEqual([0, 43, 100, null, null]);
  });

  it('names how a run ended', () => {
    expect(endStatus('returned', false)).toEqual({ status: 'DONE', error: null });
    expect(endStatus('returned', true)).toEqual({ status: 'STOPPED', error: null });
    expect(endStatus({ error: new JobStopped() }, false)).toEqual({ status: 'STOPPED', error: null });
    expect(endStatus({ error: 'x'.repeat(900) }, false).error).toHaveLength(500);
  });
});
