import { describe, expect, it } from 'vitest';

import { defineModule, job } from 'src/command-center/contract';
import { switchId } from 'src/command-center/jobs';
import { mayFlip, readHealth, setSwitch } from 'src/health/io';
import { JOB_RUN, OPS_SWITCH } from 'src/ids';
import { NO_ACCESS } from 'src/roles/viewer';

const NOW = new Date('2026-12-16T10:00:00Z');

const blank = { pulse: 'private', events: {}, commands: {}, decisions: {}, reactions: {}, writes: [] } as const;
const crm = defineModule({
  ...blank,
  id: 'crm',
  label: 'العملاء',
  jobs: {
    matchRecent: job('مطابقة', { function: 'fn-recent' }, { stop: true }),
    matchNightly: job('مطابقة بالليل', { function: 'fn-nightly' }, { stop: true }),
    officeNightly: job('عروض المكاتب', { function: 'fn-office' }),
  },
  health: { jobs: { matchRecent: { quietMinutes: 30 } } },
  switches: { matching: { label: 'المطابقة', jobs: ['matchRecent', 'matchNightly', 'officeNightly'] } },
});
const ID = switchId('crm', 'matching');

type Row = { id: string; off: boolean; version: string | null; deletedAt: string | null; changedBy?: string };
type JobRun = { id: string; jobKey: string; status: string; stopRequestedAt: string | null; stopRequestedBy: string | null };

// opsSwitch and jobRun the way setSwitch reaches them: a read with the trashed rows, create, restore, a guarded
// update, and the in-flight stop.
const fakeApi = (row: Row | null, runs: JobRun[] = []) => {
  const state = { row, runs, restored: 0, created: 0 };
  const api = {
    readAll: async (plural: string) => (plural === 'opsSwitches' && state.row ? [{ ...state.row }] : []),
    readWhereIn: async (plural: string) => (plural === 'opsSwitches' && state.row ? [state.row] : plural === 'jobRuns' ? state.runs : []),
    createMany: async (_singular: string, _plural: string, rows: Record<string, unknown>[]) => {
      if (state.row) throw new Error('A duplicate entry was detected');
      state.row = { deletedAt: null, ...(rows[0] as Omit<Row, 'deletedAt'>) };
      state.created++;
      return 1;
    },
    gql: async (query: string, variables: Record<string, unknown> = {}) => {
      if (query.includes('restoreOpsSwitches')) {
        state.restored++;
        if (state.row) state.row.deletedAt = null;
        return { restoreOpsSwitches: [] };
      }
      if (query.includes('updateOpsSwitches')) {
        const wanted = /version: \{ eq: "([^"]+)" \}/.exec(query)?.[1] ?? null;
        if (!state.row || state.row.deletedAt || state.row.version !== wanted) return { updateOpsSwitches: [] };
        Object.assign(state.row, variables.data);
        return { updateOpsSwitches: [{ id: ID }] };
      }
      if (query.includes('updateJobRuns')) {
        const keys = JSON.parse(/jobKey: \{ in: (\[[^\]]*\]) \}/.exec(query)![1]) as string[];
        const hit = state.runs.filter((r) => keys.includes(r.jobKey) && r.status === 'RUNNING' && r.stopRequestedAt === null);
        for (const run of hit) Object.assign(run, variables.data);
        return { updateJobRuns: hit.map((r) => ({ id: r.id })) };
      }
      throw new Error(`unexpected ${query}`);
    },
  };
  return { api: api as never, state };
};

const flip = (api: never, off: boolean, version: string | null) => setSwitch(api, [crm], { module: 'crm', key: 'matching', off, version }, 'محمد', NOW);

describe('setSwitch', () => {
  it('creates the row on the first flip of a never-flipped switch', async () => {
    const { api, state } = fakeApi(null);
    expect(await flip(api, true, null)).toEqual({ ok: true });
    expect(state.row).toMatchObject({ id: ID, name: 'المطابقة', module: 'crm', switchKey: 'crm.matching', off: true, changedAt: NOW.toISOString(), changedBy: 'محمد' });
    expect(state.row!.version).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses a flip from a version the person did not see, and takes null and empty alike', async () => {
    const { api, state } = fakeApi({ id: ID, off: true, version: 'seen-later', deletedAt: null });
    expect(await flip(api, false, 'seen-before')).toEqual({ ok: false, reason: expect.any(String) });
    expect(await flip(api, false, null)).toMatchObject({ ok: false });
    expect(state.row!.off).toBe(true);

    const fresh = fakeApi(null);
    expect(await flip(fresh.api, true, '')).toEqual({ ok: true });
    // A second click from the same stale page is refused: the first rewrote the version.
    expect(await flip(fresh.api, false, null)).toMatchObject({ ok: false });
  });

  it('flips back on from the version it shows, with a new version', async () => {
    const { api, state } = fakeApi({ id: ID, off: true, version: 'v1', deletedAt: null });
    expect(await flip(api, false, 'v1')).toEqual({ ok: true });
    expect(state.row).toMatchObject({ off: false, changedBy: 'محمد' });
    expect(state.row!.version).not.toBe('v1');
  });

  it('restores a trashed row, which reads as never flipped, before writing it', async () => {
    const { api, state } = fakeApi({ id: ID, off: true, version: 'v1', deletedAt: ago() });
    expect(await flip(api, true, null)).toEqual({ ok: true });
    expect(state.restored).toBe(1);
    expect(state.created).toBe(0);
    expect(state.row).toMatchObject({ off: true, deletedAt: null });
  });

  it('asks only RUNNING runs of its stop-able jobs to stop, named by the switch, and leaves a person\'s stop', async () => {
    const runs: JobRun[] = [
      { id: 'recent', jobKey: 'crm.matchRecent', status: 'RUNNING', stopRequestedAt: null, stopRequestedBy: null },
      { id: 'nightly-done', jobKey: 'crm.matchNightly', status: 'DONE', stopRequestedAt: null, stopRequestedBy: null },
      { id: 'asked', jobKey: 'crm.matchNightly', status: 'RUNNING', stopRequestedAt: '2026-12-16T09:59:00Z', stopRequestedBy: 'بابا' },
      { id: 'office', jobKey: 'crm.officeNightly', status: 'RUNNING', stopRequestedAt: null, stopRequestedBy: null },
    ];
    const { api } = fakeApi(null, runs);
    expect(await flip(api, true, null)).toEqual({ ok: true });
    expect(runs.map((r) => [r.id, r.stopRequestedBy])).toEqual([
      ['recent', 'مفتاح: المطابقة'],
      ['nightly-done', null],
      ['asked', 'بابا'],
      ['office', null],
    ]);
  });

  it('stops nothing when it turns a switch back on', async () => {
    const runs: JobRun[] = [{ id: 'recent', jobKey: 'crm.matchRecent', status: 'RUNNING', stopRequestedAt: null, stopRequestedBy: null }];
    const { api } = fakeApi({ id: ID, off: true, version: 'v1', deletedAt: null }, runs);
    expect(await flip(api, false, 'v1')).toEqual({ ok: true });
    expect(runs[0].stopRequestedAt).toBeNull();
  });

  it('refuses a switch no module declares', async () => {
    const { api } = fakeApi(null);
    expect(await setSwitch(api, [crm], { module: 'crm', key: 'toString', off: true, version: null }, 'محمد', NOW)).toMatchObject({ ok: false });
    expect(await setSwitch(api, [crm], { module: 'nope', key: 'matching', off: true, version: null }, 'محمد', NOW)).toMatchObject({ ok: false });
  });
});

describe('readHealth', () => {
  it('reads each module\'s health jobs and switches', async () => {
    const { api } = fakeApi({ id: ID, off: true, version: 'v1', deletedAt: null }, [
      { id: 'recent', jobKey: 'crm.matchRecent', status: 'DONE', stopRequestedAt: null, stopRequestedBy: null, finishedAt: ago() } as JobRun,
    ]);
    const [health] = await readHealth(api, [crm], NOW);
    expect(health).toMatchObject({ module: 'crm', state: 'paused', switches: [{ key: 'matching', off: true, version: 'v1' }] });
  });
});

function ago() {
  return new Date(NOW.getTime() - 60_000).toISOString();
}

describe('mayFlip', () => {
  const updates = (objects: string[]) => ({ ...NO_ACCESS, canRead: () => true, canUpdate: (object: string) => objects.includes(object) });

  it('lets a role that updates both opsSwitch and jobRun flip', () => {
    expect(mayFlip(updates([OPS_SWITCH.object, JOB_RUN.object]))).toBe(true);
  });

  it('refuses a seat that only reads them, or updates one of the two', () => {
    expect(mayFlip(updates([]))).toBe(false);
    expect(mayFlip(updates([OPS_SWITCH.object]))).toBe(false);
    expect(mayFlip(updates([JOB_RUN.object]))).toBe(false);
  });
});
