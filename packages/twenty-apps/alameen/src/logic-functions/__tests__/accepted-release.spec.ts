import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEAL, RELEASE_PLAN, uid } from 'src/ids';
import { type AcceptedRelease } from 'src/jobs/accepted-release';
import route from 'src/logic-functions/monthly-target.logic-function';
import { APP_OBJECT_ACCESS } from 'src/roles/access';

const state = vi.hoisted(() => ({ hidden: '', locked: false, readAll: vi.fn(), createMany: vi.fn(), updateByValueIds: vi.fn() }));
vi.mock('src/jobs/api', async (original) => ({
  ...await original<typeof import('src/jobs/api')>(), createApi: () => state,
}));
vi.mock('src/roles/viewer', async (original) => ({
  ...await original<typeof import('src/roles/viewer')>(),
  readViewerAccess: async () => ({
    canRead: () => true, canSoftDelete: () => true,
    canReadField: (_: string, field: string) => field !== state.hidden,
    canUpdateField: () => !state.locked,
  }),
}));
vi.mock('src/jobs/buyer-observations', () => ({ canMeasureFunnel: () => false }));

const post = (body: unknown = {}) => route.config.handler({ body } as Parameters<typeof route.config.handler>[0]);
const accepted: AcceptedRelease = {
  month: '2026-12', day: 10, mode: 'cash', target: 60_000, gap: 60_000,
  draft: { pipeline: '0', other: '0', commission: '30000', close: '10', held: '30', qualified: '2', viewers: '500', yield: '3', lag: '7', capacity: '3' },
};
const id = uid('releasePlan.' + accepted.month);
const submit = (acceptRelease: unknown = accepted, revision = '') => post({ acceptRelease, revision });

describe('shared monthly release acceptance', () => {
  let row: { version: string } | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    vi.stubEnv('MONTHLY_TARGET', '60000');
    state.hidden = '';
    state.locked = false;
    row = undefined;
    state.readAll.mockReset().mockImplementation(async (table: string, _: string, filter: string) =>
      table === 'releasePlans' && filter.includes(id) && row ? [row] : []);
    state.createMany.mockReset().mockImplementation(async (_singular, _plural, rows) => {
      row = rows[0];
      return 1;
    });
    state.updateByValueIds.mockReset().mockImplementation(async (_singular, _plural, changes, data) => {
      row = data(changes[0].value);
      return [id];
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('shares a single plan across readers, guards edits and starts a new Cairo month empty', async () => {
    expect(APP_OBJECT_ACCESS.releasePlan).toEqual({ partner: 'edit', salesperson: 'none', outsider: 'none' });
    expect(await post()).toMatchObject({ release: { accepted: null, revision: '', canAccept: true } });
    const first = await submit();
    expect(first).toMatchObject({ saved: true, release: { accepted } });
    expect(state.createMany).toHaveBeenCalledWith('ReleasePlan', 'ReleasePlans', [{ id, name: accepted.month, version: JSON.stringify(accepted) }]);
    const read = await post();
    if (!read.release) throw new Error('Missing release state');
    expect(first).toEqual({ saved: true, release: read.release });
    const edited = { ...accepted, draft: { ...accepted.draft, viewers: '450' } };
    const revision = read.release.revision;
    expect(await submit(edited, revision)).toMatchObject({ saved: true, release: { accepted: edited } });
    expect(state.updateByValueIds.mock.calls[0][4]).toBe(`version: { eq: ${JSON.stringify(JSON.stringify(accepted))} }`);
    expect(await submit(accepted, revision)).toEqual({ saved: false });
    expect(state.updateByValueIds).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-12-31T22:30:00Z'));
    expect(await post()).toMatchObject({ release: { accepted: null, revision: '' } });
  });

  it('requires explicit restoration before replacing a trashed plan', async () => {
    state.readAll.mockImplementation(async (table: string, _: string, filter: string) =>
      table === 'releasePlans' && filter.includes('deletedAt') ? [{ version: JSON.stringify(accepted), deletedAt: '2026-12-10' }] : []);
    expect(await post()).toMatchObject({ release: { accepted: null, canAccept: false, trashed: true } });
    expect(await submit()).toEqual({ saved: false });
    expect(state.createMany).not.toHaveBeenCalled();
  });

  it('retains the comparable source when measured rates replace missing assumptions', async () => {
    const cohort = { source: 'Page · Reels', start: '2026-10-01', end: '2026-10-31', through: '2026-11-30',
      releases: '10', viewers: '5000', qualified: '100', held: '30', deals: '3' };
    const measured = { ...accepted, draft: { ...accepted.draft, qualified: '', viewers: '' }, cohort };
    expect(await submit(measured)).toMatchObject({ saved: true, release: { accepted: measured } });
    state.locked = true;
    expect(await post()).toMatchObject({ release: { accepted: measured, canAccept: false } });
  });

  it('keeps an old snapshot for comparison but rejects a changed target or date on acceptance', async () => {
    const first = await submit();
    if (!first.release) throw new Error('Missing release state');
    vi.stubEnv('MONTHLY_TARGET', '50000');
    expect(await post()).toMatchObject({ release: { accepted }, report: { target: 50000 } });
    expect(await submit(accepted, first.release.revision)).toEqual({ saved: false });
    vi.stubEnv('MONTHLY_TARGET', '60000');
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    expect(await submit(accepted, first.release.revision)).toEqual({ saved: false });
    expect(state.updateByValueIds).not.toHaveBeenCalled();
  });

  it('rejects forged context, invalid math and malformed records on read or write', async () => {
    const cohort = { source: 'Page', start: '2026-10-01', end: '2026-10-31', through: '2026-11-30',
      releases: '10', viewers: '2000', qualified: '0', held: '0', deals: '0' };
    for (const input of [null, { ...accepted, gap: 50000 }, { ...accepted, mode: 'deals' },
      { ...accepted, month: '2026-11' }, { ...accepted, draft: null }, { ...accepted, cohort },
      { ...accepted, draft: { ...accepted.draft, viewers: 500 } },
      { ...accepted, draft: { ...accepted.draft, qualified: '' } },
      { ...accepted, draft: { ...accepted.draft, lag: '1'.repeat(49) } }]) {
      expect(await submit(input)).toEqual({ saved: false });
    }
    expect(state.createMany).not.toHaveBeenCalled();
    for (const version of ['broken', JSON.stringify({ ...accepted, cohort }), JSON.stringify({ ...accepted, draft: [] })]) {
      row = { version };
      expect(await post()).toMatchObject({ release: { accepted: null } });
    }
  });

  it('requires the report and release field permissions independently', async () => {
    state.hidden = DEAL.field.stage;
    expect(await submit()).toEqual({ saved: false });
    state.hidden = RELEASE_PLAN.field.name;
    expect(await submit()).toEqual({ saved: false });
    state.hidden = RELEASE_PLAN.field.version;
    expect(await post()).toMatchObject({ report: { target: 60000 }, release: { canAccept: false, accepted: null } });
    expect(await submit()).toEqual({ saved: false });
    expect(state.readAll.mock.calls.map(([table]) => table)).not.toContain('releasePlans');
    state.hidden = '';
    state.locked = true;
    expect(await submit()).toEqual({ saved: false });
    expect(state.createMany).not.toHaveBeenCalled();
  });

  it('does not claim success on concurrent creation, failed readback or a lost update', async () => {
    state.createMany.mockRejectedValueOnce(new Error('A duplicate entry was detected')).mockResolvedValueOnce(1);
    expect(await submit()).toEqual({ saved: false });
    expect(await submit()).toEqual({ saved: false });
    const first = await submit();
    if (!first.release) throw new Error('Missing release state');
    state.updateByValueIds.mockResolvedValueOnce([]);
    expect(await submit(accepted, first.release.revision)).toEqual({ saved: false });
  });
});
