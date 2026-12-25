import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { act } from 'src/decisions/io';
import { afterNurtureCall, monthlyDraft, monthlyRows } from 'src/decisions/nurture';
import { type Mark } from 'src/decisions/queue';
import { activeContact, proofFields } from 'src/jobs/contact-permission';
import * as access from 'src/roles/viewer';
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
  const proof = {
    id, whatsappConsentAt: '2020-01-01', whatsappConsentHow: 'CALL', whatsappConsentScope: 'HOME_VALUE',
    whatsappWithdrawnAt: null as string | null, inLeadsGroup: true, onBroadcastList: true,
  };
  const readProof = vi.fn(async () => [proof]);
  const marks: (Mark & { id: string })[] = [];
  const calls: { id: string; personId: string; outcome: string; calledAt: string }[] = [];
  const api = {
    metadata: async () => ({ currentUser: { workspaceMember: { locale: 'en' } } }),
    readAll: vi.fn(async (plural: string) => plural === 'people' ? [person] : []),
    readWhereIn: async (plural: string, fields: string, field: string, ids: string[], filter?: string) => {
      if (plural === 'people' && fields === `id ${proofFields}` && field === 'id' && filter === activeContact && ids.includes(id)) return readProof();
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
  return { api, calls, row, proof, readProof };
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
    expect(await monthlyDraft(api, viewer, now, id, version)).toEqual({ status: 'stale' });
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
    expect(await monthlyDraft(api, readOnly, now, id, version)).toEqual({ status: 'stale' });
    expect(api.createMany).not.toHaveBeenCalled();
  });

  it('requires fresh home-value proof even for a member of both lists with the same reminder version', async () => {
    const { api, row, proof, readProof } = fixture();
    const { version } = await row();
    const prepare = () => monthlyDraft(api, viewer, now, id, version);
    const rights = vi.spyOn(access, 'readViewerAccess').mockResolvedValue(viewer);
    try {
      for (const scope of ['REQUEST_ONLY', 'SIMILAR_LISTINGS', '']) {
        proof.whatsappConsentScope = scope;
        expect(await prepare()).toEqual({ status: 'blocked' });
      }
      proof.whatsappConsentScope = 'HOME_VALUE';
      rights.mockResolvedValueOnce(NO_ACCESS);
      expect(await prepare()).toEqual({ status: 'blocked' });
      readProof.mockRejectedValueOnce(new Error('unavailable'));
      expect(await prepare()).toEqual({ status: 'blocked' });
      expect(await prepare()).toEqual({ status: 'private', text: 'Hello Sami, would you like an update on home values in your area?' });
      proof.whatsappWithdrawnAt = '2020-01-02';
      expect(await prepare()).toEqual({ status: 'blocked' });
      expect(api.createMany).not.toHaveBeenCalled();
      expect(api.updateByValue).not.toHaveBeenCalled();
    } finally {
      rights.mockRestore();
    }
  });
});
