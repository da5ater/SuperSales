import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { act } from 'src/decisions/io';
import { afterNurtureCall, monthlyDraft, monthlyRows } from 'src/decisions/nurture';
import { type Mark } from 'src/decisions/queue';
import { NO_ACCESS, type ViewerAccess } from 'src/roles/viewer';

const viewer: ViewerAccess = { canRead: () => true, canUpdate: () => true, canReadField: () => true, canUpdateField: () => true };
const now = new Date('2026-12-25T08:00:00Z');
const id = '00000000-0000-4000-8000-000000000275';
const person = {
  id, name: { firstName: 'Sami', lastName: '' }, createdAt: '2026-10-01T08:00:00Z',
  buyerStage: 'DEAL', sellerStage: null, brokerStatus: null, lostReason: null,
  nurtureGroup: 'PAST_CLIENT', lastContactAt: null, nurtureDueAt: '2026-10-31T08:00:00Z',
};

const fixture = () => {
  const marks: (Mark & { id: string })[] = [];
  const calls: { id: string; personId: string; outcome: string; calledAt: string }[] = [];
  const api = {
    metadata: async () => ({ currentUser: { workspaceMember: { locale: 'en' } } }),
    readAll: vi.fn(async (plural: string) => plural === 'people' ? [person] : []),
    readWhereIn: async (plural: string, _fields: string, _field: string, ids: string[]) => {
      if (plural === 'people' && ids.includes(id)) return [person];
      if (plural === 'calls') return calls;
      return plural === 'decisionMarks' ? marks : [];
    },
    createMany: vi.fn(async (_singular: string, _plural: string, rows: typeof marks) => {
      if (marks.some((mark) => rows.some((row) => row.id === mark.id))) throw new Error('A duplicate entry was detected');
      marks.push(...rows.map((row) => ({ ...row, updatedAt: now.toISOString() })));
    }),
    gql: vi.fn().mockRejectedValue(new Error('Partner cannot restore marks')),
    updateByValueIds: vi.fn(async (_singular: string, _plural: string, [{ id, value }]: { id: string; value: Partial<Mark> }[]) => {
      const mark = marks.find((row) => row.id === id);
      if (!mark) return [];
      Object.assign(mark, value);
      return [id];
    }),
    updateByValue: vi.fn(),
  } as unknown as Api;
  const row = async () => (await monthlyRows(api, viewer, now, id)).rows![0];
  return { api, calls, row };
};

describe('monthly follow-up', () => {
  it('snoozes the reminder only and rechecks the dated source after an answer', async () => {
    const { api, calls, row } = fixture();
    const { key, version, dueAt } = await row();
    const until = '2026-12-26T08:00:00.000Z';
    const answer = { action: 'snooze', version, until } as const;
    expect(await act(api, [], viewer, key, answer, now)).toEqual({ ok: true });
    calls.push({ id: 'failed', personId: id, outcome: 'NO_ANSWER', calledAt: now.toISOString() });
    expect(await row()).toMatchObject({ until, dueAt, version });
    expect(await monthlyDraft(api, viewer, now, id, version, async () => true)).toEqual({ status: 'stale' });
    calls.push({ id: 'answered', personId: id, outcome: 'SPOKE', calledAt: now.toISOString() });
    await afterNurtureCall(api, viewer, id, now);
    const next = await row();
    expect(next).toMatchObject({ until: null, due: false, dueAt: '2027-01-24T08:00:00.000Z' });
    expect((await monthlyRows(api, viewer, now)).rows).toEqual([next]);
    expect(api.updateByValue).toHaveBeenCalledWith('Person', 'People', [{
      id, value: { lastContactAt: now.toISOString(), nurtureDueAt: next.dueAt, nurtureGroup: 'PAST_CLIENT' },
    }], expect.any(Function));
    expect(await act(api, [], viewer, key, answer, now)).toMatchObject({ ok: false });
  });

  it('lets a partner snooze again after expiry without restoring the live mark', async () => {
    const { api, row } = fixture();
    const partner = { ...viewer, canSoftDelete: () => false };
    const { key, version } = await row();
    const expiry = new Date('2026-12-26T08:00:00Z');
    const answer = { action: 'snooze', version, until: expiry.toISOString() } as const;
    expect(await act(api, [], partner, key, answer, now)).toEqual({ ok: true });
    const until = '2026-12-27T08:00:00.000Z';
    expect(await act(api, [], partner, key, { ...answer, until }, expiry)).toEqual({ ok: true });
    expect((await monthlyRows(api, partner, expiry, id)).rows).toMatchObject([{ until }]);
  });

  it('keeps a saved call successful when the People projection cannot refresh', async () => {
    const { api, calls } = fixture();
    calls.push({ id: 'answered', personId: id, outcome: 'SPOKE', calledAt: now.toISOString() });
    vi.mocked(api.updateByValue).mockRejectedValueOnce(new Error('unavailable'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(afterNurtureCall(api, viewer, id, now)).resolves.toBeUndefined();
      expect(warning).toHaveBeenCalledOnce();
    } finally {
      warning.mockRestore();
    }
  });

  it('excludes restricted callers from reads and rejects their writes', async () => {
    const { api } = fixture();
    expect((await monthlyRows(api, NO_ACCESS, now)).rows).toBeNull();
    expect(api.readAll).not.toHaveBeenCalled();
    const { key, version } = (await monthlyRows(api, viewer, now)).rows![0];
    const readOnly = { ...viewer, canUpdate: () => false };
    expect(await act(api, [], readOnly, key, { action: 'snooze', until: '2026-12-26', version }, now)).toMatchObject({ ok: false });
    expect(await monthlyDraft(api, readOnly, now, id, version, async () => true)).toEqual({ status: 'stale' });
    expect(api.createMany).not.toHaveBeenCalled();
  });

  it('checks home-value permission again for each private draft and never writes a message', async () => {
    const { api, row } = fixture();
    const { version } = await row();
    const scopes = new Set(['SIMILAR_LISTINGS']);
    const prepare = () => monthlyDraft(api, viewer, now, id, version, async (_api, personId, purpose) => personId === id && scopes.has(purpose));
    expect(await monthlyDraft(api, viewer, now, id, version)).toEqual({ status: 'blocked' });
    expect(await monthlyDraft(api, viewer, now, id, version, async () => { throw new Error('unavailable'); })).toEqual({ status: 'blocked' });
    expect(await prepare()).toEqual({ status: 'blocked' });
    scopes.add('HOME_VALUE');
    expect(await prepare()).toEqual({ status: 'private', text: 'Hello Sami, would you like an update on home values in your area?' });
    scopes.delete('HOME_VALUE');
    expect(await prepare()).toEqual({ status: 'blocked' });
    expect(api.createMany).not.toHaveBeenCalled();
    expect(api.updateByValue).not.toHaveBeenCalled();
  });
});
