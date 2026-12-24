import { describe, expect, it } from 'vitest';

import { defineModule, job } from 'src/command-center/contract';
import { switchId } from 'src/command-center/jobs';
import { allHealth, moduleHealth, restate, type SwitchRow } from 'src/health/health';
import { type RunRow } from 'src/running/now';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const blank = { pulse: 'private', events: {}, commands: {}, decisions: {}, reactions: {}, writes: [] } as const;
const crm = defineModule({
  ...blank,
  id: 'crm',
  label: 'العملاء',
  jobs: {
    recent: job('كل خمس دقايق', { function: 'fn-recent' }, { stop: true, heartbeatSeconds: 15 }),
    nightly: job('بالليل', { function: 'fn-nightly' }, { heartbeatSeconds: 30 }),
    onEdit: job('حدث', { function: 'fn-edit' }, { lane: 'hidden' }),
  },
  health: { jobs: { recent: { quietMinutes: 30 }, nightly: { quietMinutes: 1560 } } },
  switches: { matching: { label: 'المطابقة', jobs: ['recent'] }, all: { label: 'الكل', jobs: ['recent', 'nightly'] } },
});

const row = (jobKey: string, more: Partial<RunRow>): RunRow => ({
  id: `${jobKey}-${more.startedAt ?? ''}`,
  name: null,
  module: 'crm',
  jobKey,
  status: 'DONE',
  step: null,
  progress: null,
  runId: null,
  startedAt: ago(10),
  heartbeatAt: ago(9),
  finishedAt: ago(9),
  stopRequestedAt: null,
  stopRequestedBy: null,
  error: null,
  ...more,
});
const off = (key: string, more: Partial<SwitchRow> = {}): SwitchRow => ({ id: switchId('crm', key), off: true, changedAt: ago(5), changedBy: 'محمد', version: 'v1', ...more });

const health = (rows: RunRow[], switches: SwitchRow[] = []) => moduleHealth(crm, rows, switches, NOW)!;
const states = (rows: RunRow[], switches: SwitchRow[] = []) => Object.fromEntries(health(rows, switches).jobs.map((j) => [j.key, j.state]));

describe('module health', () => {
  it('is ok when every health job finished within its quiet time', () => {
    const result = health([row('crm.recent', {}), row('crm.nightly', { finishedAt: ago(1500) })]);
    expect(result.state).toBe('ok');
    expect(result.jobs.map((j) => [j.key, j.state, j.lastFinishedAt])).toEqual([
      ['recent', 'ok', ago(9)],
      ['nightly', 'ok', ago(1500)],
    ]);
  });

  it('is late when a job has not finished within its quiet time, and a running, beating run counts as fresh', () => {
    expect(states([row('crm.recent', { finishedAt: ago(31) }), row('crm.nightly', {})])).toEqual({ recent: 'late', nightly: 'ok' });
    const running = row('crm.recent', { status: 'RUNNING', finishedAt: null, heartbeatAt: new Date(NOW - 5000).toISOString() });
    expect(states([running, row('crm.nightly', {})])).toEqual({ recent: 'ok', nightly: 'ok' });
  });

  it('is failing when the last run failed, with its error, or is RUNNING and stopped beating', () => {
    const result = health([row('crm.recent', { status: 'FAILED', error: 'Twenty refused' }), row('crm.nightly', {})]);
    expect(result.state).toBe('failing');
    expect(result.jobs[0]).toMatchObject({ state: 'failing', lastStatus: 'FAILED', error: 'Twenty refused' });

    // 31 s without a beat is more than twice its 15 s heartbeat: the process was killed.
    const dead = row('crm.recent', { status: 'RUNNING', finishedAt: null, heartbeatAt: new Date(NOW - 31_000).toISOString() });
    expect(states([dead, row('crm.nightly', {})]).recent).toBe('failing');
  });

  it('reads the latest row of a job across its rows', () => {
    const older = row('crm.recent', { id: 'a', status: 'FAILED', finishedAt: ago(20), error: 'old' });
    const newer = row('crm.recent', { id: 'b', finishedAt: ago(2) });
    expect(health([newer, older, row('crm.nightly', {})]).jobs[0]).toMatchObject({ state: 'ok', lastStatus: 'DONE', error: null, lastFinishedAt: ago(2) });
  });

  it('is unknown for a job that never ran, and the worst state wins: failing, late, unknown, ok', () => {
    expect(health([row('crm.recent', {})]).state).toBe('unknown');
    expect(health([row('crm.nightly', { finishedAt: ago(2000) })]).state).toBe('late');
    expect(health([row('crm.recent', { status: 'FAILED' }), row('crm.nightly', { finishedAt: ago(2000) })]).state).toBe('failing');
  });

  it('shows a job its off switch covers as paused, and the module paused only when every health job is', () => {
    const rows = [row('crm.recent', { finishedAt: ago(60) }), row('crm.nightly', {})];
    const one = health(rows, [off('matching')]);
    expect(one.jobs.map((j) => j.state)).toEqual(['paused', 'ok']);
    expect(one.state).toBe('ok');
    expect(one.switches).toEqual([
      { key: 'matching', label: 'المطابقة', off: true, changedAt: ago(5), changedBy: 'محمد', version: 'v1' },
      { key: 'all', label: 'الكل', off: false, changedAt: null, changedBy: null, version: null },
    ]);
    expect(health(rows, [off('all')]).state).toBe('paused');
    // A switch turned back on keeps its row, off false.
    expect(health(rows, [off('all', { off: false })]).state).toBe('late');
  });

  it('leaves out a module with no health job and no switch, and reads one with switches only as paused or ok', () => {
    const quiet = defineModule({ ...blank, id: 'quiet', label: 'هادي', jobs: {}, health: { jobs: {} }, switches: {} });
    const poster = defineModule({
      ...blank,
      id: 'posts',
      label: 'البوستات',
      jobs: { publish: job('نشر', { function: 'fn-publish' }) },
      health: { jobs: {} },
      switches: { autoPosting: { label: 'النشر التلقائي', jobs: ['publish'] } },
    });
    expect(allHealth([quiet, poster], [], [], NOW).map((m) => [m.module, m.state])).toEqual([['posts', 'ok']]);
    const paused = { id: switchId('posts', 'autoPosting'), off: true, changedAt: null, changedBy: null, version: 'v' };
    expect(allHealth([poster], [], [paused], NOW)[0].state).toBe('paused');
  });

  it('turns a quiet job late on a later tick without the route', () => {
    const now = health([row('crm.recent', { finishedAt: ago(29) }), row('crm.nightly', {})]);
    expect(now.state).toBe('ok');
    expect(restate(now, NOW + 2 * 60_000)).toMatchObject({ state: 'late', jobs: [{ state: 'late' }, { state: 'ok' }] });
  });
});

it('points to the precise failing run, preserving the earlier success and excluding stopped runs', () => {
  const failed = row('crm.recent', { id: 'stable', runId: 'exact', status: 'FAILED', finishedAt: ago(1), error: 'failed' });
  const stopped = row('crm.recent', { status: 'STOPPED', finishedAt: ago(2) });
  expect(health([failed, stopped]).jobs[0]).toMatchObject({ lastRunId: 'exact', lastSuccessAt: null });
  expect(health([row('crm.recent', { finishedAt: ago(4) }), failed, stopped]).jobs[0]).toMatchObject({
    lastRunId: 'exact', lastSuccessAt: ago(4), state: 'failing',
  });
});
