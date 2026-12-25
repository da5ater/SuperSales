import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clampProgress, endStatus, JobRunConflict, JobStopped, jobRunId, type Run, runTracked, type TrackedJob } from 'src/running/track';

const job: TrackedJob = { ref: 'crm.matchNightly', module: 'crm', label: 'مطابقة', heartbeatSeconds: 30 };

// A jobRun table of one row, the way the tracker reaches it: create, restore, guarded update.
const fakeApi = ({ existing = false, failing = false } = {}) => {
  const state = { row: null as Record<string, unknown> | null, stopRequestedAt: null as string | null, writes: [] as Record<string, unknown>[], restored: 0 };
  if (existing) state.row = { runId: 'old' };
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
      if (query.includes('jobRun(filter:')) return { jobRun: { ...state.row } };
      if (query.includes('runId: { eq: $previous }') && variables.previous !== state.row?.runId) return { updateJobRuns: [] };
      const data = variables.data as Record<string, unknown>;
      const runId = /runId: \{ eq: "([^"]+)" \}/.exec(query)?.[1];
      if (!state.row || (runId && state.row.runId !== runId)) return { updateJobRuns: [] };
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

  it.each([true, false])('only one retry of the displayed run starts work (existing row: %s)', async (existing) => {
    const { api, state } = fakeApi({ existing });
    const previous = existing ? { runId: 'old', status: 'FAILED' as const, finishedAt: null } : null;
    const work = vi.fn(async () => 'counted');
    const retry = () => runTracked(api, job, null, work, undefined, previous);
    const [first, second] = await Promise.allSettled([retry(), retry()]);
    expect(first).toEqual({ status: 'fulfilled', value: 'counted' });
    expect(second).toEqual({ status: 'rejected', reason: expect.any(JobRunConflict) });
    expect(work).toHaveBeenCalledTimes(1);
    expect(state.restored).toBe(0);
    expect(state.row).toMatchObject({ status: 'DONE' });
  });

  it.each([true, false])('refuses work when the retry claim is denied (existing row: %s)', async (existing) => {
    const { api, state } = fakeApi({ existing, failing: true });
    const previous = existing ? { runId: 'old', status: 'FAILED' as const, finishedAt: null } : null;
    const work = vi.fn(async () => 'counted');
    await expect(runTracked(api, job, null, work, undefined, previous)).rejects.toThrow('down');
    expect(work).not.toHaveBeenCalled();
    expect(state.writes).toEqual([]);
  });

  it('carries the prior release’s DONE timestamp through the first failed run', async () => {
    const { api, state } = fakeApi();
    const finishedAt = '2026-12-12T03:00:00.000Z';
    state.row = { runId: 'legacy', status: 'DONE', finishedAt };
    await expect(runTracked(api, job, null, async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(state.row).toMatchObject({ status: 'FAILED', lastSuccessAt: finishedAt });
  });

  it('leaves a newer run untouched when an older start was delayed before the read', async () => {
    const { api, state } = fakeApi();
    const newer = { runId: 'newer', status: 'DONE', startedAt: '2026-12-13T10:00:01.000Z', finishedAt: '2026-12-13T10:00:02.000Z' };
    state.row = { ...newer };
    await runTracked(api, job, null, async () => true);
    expect(state.row).toEqual(newer);
    expect(state.writes).toHaveLength(0);
  });

  it('does not install a legacy success over a competing execution', async () => {
    const { api, state, calls } = fakeApi();
    state.row = { runId: 'legacy', status: 'DONE', finishedAt: '2026-12-12T03:00:00.000Z' };
    const original = calls.gql.getMockImplementation()!;
    const newer = { runId: 'newer', status: 'DONE', lastSuccessAt: '2026-12-13T09:59:00.000Z' };
    calls.gql.mockImplementation(async (query, variables) => {
      const result = await original(query, variables);
      if (query.includes('jobRun(filter:')) state.row = { ...newer };
      return result;
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await runTracked(api, job, null, async () => true);
      expect(state.row).toEqual(newer);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('could not start'));
    } finally { error.mockRestore(); }
  });

  it('retains the last success when the next execution replaces the same row and fails', async () => {
    const { api, state } = fakeApi();
    await runTracked(api, job, null, async () => true);
    const success = state.row!.finishedAt;
    const execution = state.row!.runId;
    await vi.advanceTimersByTimeAsync(5000);
    await expect(runTracked(api, job, null, async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(state.row!.runId).not.toBe(execution);
    expect(state.row).toMatchObject({ status: 'FAILED', lastSuccessAt: success });
  });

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
    // The first step at once, the last one 2 s later, a beat 30 s after that (32 s) and again at 62 s, then the end.
    const steps = state.writes.filter((write) => 'step' in write && !('status' in write)).map((write) => write.step);
    expect(steps).toEqual(['بطابق 1 من 3', 'بطابق 3 من 3']);
    expect(state.writes.filter((write) => Object.keys(write).join() === 'heartbeatAt')).toHaveLength(1);
  });

  // Each write is an event every open اليوم tab reloads on: at most one write per 2 s, and none skipped for longer
  // than a beat, so a live run never looks dead.
  it('writes a step at most every 2 s and beats only after a quiet interval', async () => {
    const { api, state } = fakeApi();
    const at: number[] = [];
    const start = Date.now();
    const original = (api as { gql: (query: string, variables?: Record<string, unknown>) => Promise<unknown> }).gql;
    (api as { gql: unknown }).gql = async (query: string, variables?: Record<string, unknown>) => {
      at.push(Date.now() - start);
      return original(query, variables);
    };
    await runTracked(api, { ...job, heartbeatSeconds: 2 }, null, async (run) => {
      for (let second = 0; second < 10; second++) {
        run.step(`خطوة ${second}`);
        await vi.advanceTimersByTimeAsync(1000);
      }
      await vi.advanceTimersByTimeAsync(5000);
    });

    const kinds = state.writes.map((write) => ('status' in write ? 'end' : 'step' in write ? 'step' : 'beat'));
    expect(kinds).toEqual(['step', 'step', 'step', 'step', 'step', 'step', 'beat', 'beat', 'end']);
    expect(at).toEqual([0, 2000, 4000, 6000, 8000, 10_000, 12_000, 14_000, 15_000]);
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

  it('returns the job\'s result 5 s after it ends when Twenty never answers', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hanging = { createMany: vi.fn(() => new Promise(() => {})), gql: vi.fn(() => new Promise(() => {})) };
    let late: Run | null = null;
    const done = runTracked(hanging as never, job, null, async (run) => {
      late = run;
      return 'finished';
    });
    await vi.advanceTimersByTimeAsync(5000);

    expect(await done).toBe('finished');
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('did not answer'));
    // A step after the end writes nothing and arms no timer.
    late!.step('بعد ما خلص');
    expect(vi.getTimerCount()).toBe(0);
    errors.mockRestore();
  });

  it('writes nothing for an older run once a newer one took the row', async () => {
    const { api, state } = fakeApi();
    const done = runTracked(api, job, null, async () => {
      await vi.advanceTimersByTimeAsync(1);
      state.row = { ...state.row, runId: 'newer', status: 'RUNNING' };
      return 'ok';
    });
    await done;
    expect(state.row).toMatchObject({ runId: 'newer', status: 'RUNNING' });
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
