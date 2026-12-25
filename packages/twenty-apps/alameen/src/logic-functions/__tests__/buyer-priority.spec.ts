import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { viewingStatus, type ViewingRecord } from 'src/command-center/crm/events';
import { type OpsEventRow } from 'src/command-center/emit';
import { type PriorityAnswer, type PriorityCommand } from 'src/decisions/buyer-priority';
import { CALL, OPS_EVENT, VIEWING } from 'src/ids';
import route from 'src/logic-functions/buyer-priority.logic-function';
import statusUpdate from 'src/logic-functions/crm-viewing-status.logic-function';

const state = vi.hoisted(() => ({
  rows: [] as OpsEventRow[],
  people: [] as { id: string; buyerStage: string; temperature: string }[],
  blocked: new Set<string>(),
  writable: true,
  reads: vi.fn(),
}));
vi.mock('src/jobs/api', async (original) => ({
  ...(await original<typeof import('src/jobs/api')>()),
  createApi: () => ({
    readAll: async (plural: string) => {
      state.reads(plural);
      return plural === 'people' ? state.people : [];
    },
    readWhereIn: async (plural: string) => {
      state.reads(plural);
      return plural === 'workspaceMembers' ? [{ id: 'actor', name: { firstName: 'اختبار', lastName: 'عينة' } }] : state.rows;
    },
    createMany: async (_single: string, plural: string, rows: OpsEventRow[]) => {
      expect(plural).toBe('OpsEvents');
      state.rows.push(...rows);
      return rows.length;
    },
  }),
}));
vi.mock('src/roles/viewer', () => ({
  readViewerAccess: async () => ({
    canRead: (id: string) => !state.blocked.has(id),
    canReadField: (_: string, id: string) => !state.blocked.has(id),
    canUpdate: () => state.writable,
    canUpdateField: (_: string, id: string) => !state.blocked.has(id),
  }),
}));
vi.mock('src/pulse/new-listings', () => ({ userIdOfToken: () => 'member' }));

const request = (body: PriorityCommand) =>
  route.config.handler({ body } as Parameters<typeof route.config.handler>[0]) as Promise<PriorityAnswer>;
const mark = { action: 'mark', buyerId: 'buyer', hot: true, reason: 'مراجعة' } as const;

describe('the buyer priority route', () => {
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-25T21:59:59Z'));
    state.rows = [];
    state.people = [{ id: 'buyer', buyerStage: 'STARTED', temperature: 'WARM' }];
    state.blocked.clear();
    state.writable = true;
    state.reads.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('returns no history or source data to a restricted seat and refuses read-only edits', async () => {
    for (const blocked of [OPS_EVENT.object, OPS_EVENT.field.payload, CALL.field.outcome, VIEWING.field.status, VIEWING.field.startsAt]) {
      state.blocked = new Set([blocked]);
      expect(await request({ action: 'read' })).toMatchObject({ ok: false });
    }
    state.blocked.clear();
    state.writable = false;
    expect(await request(mark)).toMatchObject({ ok: false });
    expect(await request({ action: 'save' })).toMatchObject({ ok: false });
    expect(state.reads).not.toHaveBeenCalled();
    expect(await request({ action: 'read' })).toMatchObject({ ok: true, canWrite: false });
    expect(state.rows).toEqual([]);
  });

  it('requires an eligible buyer and reason, and never saves an empty comparison', async () => {
    expect(await request({ ...mark, reason: ' ' })).toMatchObject({ ok: false });
    expect(await request({ ...mark, reason: 'س'.repeat(201) })).toMatchObject({ ok: false });
    state.people[0].buyerStage = 'LOST';
    expect(await request(mark)).toMatchObject({ ok: false });
    expect(await request({ action: 'save' })).toMatchObject({ ok: false });
    expect(await request({ action: 'read' })).toMatchObject({ ok: true, buyers: [], snapshots: [], comparison: null });
    expect(state.rows).toEqual([]);
  });

  const viewing = (buyerId: string | null, at: string): ViewingRecord => ({
    buyerId, startsAt: '2026-12-26T10:00:00Z', createdAt: '2026-12-26T11:00:00Z', updatedAt: at, status: 'DONE',
  });
  const changeBuyer = async (from: string | null, to: string | null, time = '2026-12-27T11:00:00Z') => {
    state.people.push({ id: 'other', buyerStage: 'QUALIFIED', temperature: 'WARM' });
    await request({ action: 'save' });
    const before = viewing(from, '2026-12-26T11:00:00Z');
    const after = viewing(to, time);
    state.rows.push(...viewingStatus({ recordId: 'v', properties: { after: before } }));
    state.rows.push(...viewingStatus({ recordId: 'v', properties: { before, after } }));
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'));
    return request({ action: 'read' });
  };

  it('records the first buyer attachment by the native relation field without inventing an earlier subject', async () => {
    expect(statusUpdate.config.databaseEventTriggerSettings?.updatedFields).toContain('buyer');
    const result = await changeBuyer(null, 'buyer');
    expect(state.rows.slice(1)).toMatchObject([{ subjectId: 'buyer', occurredAt: '2026-12-27T11:00:00.000Z' }]);
    expect(result).toMatchObject({ comparison: { rows: [{ held: null, viewings: [{ statusAt: null }] }, { held: false }] } });
  });

  it('moves a reassigned viewing to its latest buyer only', async () => {
    expect(await changeBuyer('buyer', 'other')).toMatchObject({ comparison: { rows: [{ held: false }, { held: true }] } });
  });

  it('removes attendance when the relationship is cleared', async () => {
    expect(await changeBuyer('buyer', null)).toMatchObject({ comparison: { rows: [{ held: false }, { held: false }] } });
    expect(state.rows[2]).toMatchObject({ subjectId: 'buyer', payload: { buyerId: null } });
  });

  it('keeps the buyer at the cutoff when a viewing is reassigned after follow-up', async () => {
    expect(await changeBuyer('buyer', 'other', '2027-01-30T11:00:00Z')).toMatchObject({ comparison: { rows: [{ held: true }, { held: false }] } });
  });

  it('reopens the saved ranking after midnight with the original choice, seat and eligibility intact', async () => {
    await request(mark);
    await request(mark);
    expect(state.rows).toMatchObject([{ actorId: 'actor', eventType: 'crm.buyer.priority', personId: 'buyer' }]);
    const saved = await request({ action: 'save' });
    expect(saved).toMatchObject({ ok: true, comparison: { eligible: 1, manual: { total: 1, unknown: 1 } } });
    const snapshotId = state.rows[1].id;
    vi.setSystemTime(new Date('2026-12-25T22:00:00Z'));
    state.people.push({ id: 'new', buyerStage: 'QUALIFIED', temperature: 'HOT' });
    await request({ action: 'save' });
    const reopened = await request({ action: 'read', snapshotId });
    expect(reopened).toMatchObject({
      ok: true,
      buyers: [
        { manual: false, temperature: 'WARM', history: [{ reason: mark.reason, by: 'اختبار عينة', hot: true }] },
        { manual: false, temperature: 'HOT' },
      ],
      comparison: { id: snapshotId, eligible: 1, rows: [{ id: 'buyer', manual: true }] },
    });
  });
});
