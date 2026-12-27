import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { DEAL, DEAL_PAYMENT, uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { NO_ACCESS } from 'src/roles/viewer';
import { manageScripts, revise } from 'src/scripts/approved';
import { compare, type Enrollment, validEnrollment } from 'src/scripts/comparison';
import { type Draft } from 'src/scripts/draft';
import { scriptLink } from 'src/scripts/exposure';
import { study } from 'src/scripts/study';

const key = 'replay';
const variableId = uid('script.source.' + key);
const versionId = randomUUID();
const fields = {
  owner: 'Example', sourceChannel: 'Poster', hypothesis: 'Attendance', eligibility: 'Fictional', guardrails: 'Manual',
  startsOn: '2026-05-01', endsOn: '2026-05-31', check_after: '2026-06-01', script: 'Private script', keep_rule: 'Review', drop_rule: 'Review',
};
const approval = { fields, versionId, approvedAt: '2026-05-01T14:00:00.000Z', selected: { type: 'script' }, sourceRevision: randomUUID() };
const draft: Draft = {
  ...approval, variableId, approved: approval, key, history: [], paused: true, sources: [], conflicts: [], revision: randomUUID(),
};
const now = Date.parse('2026-05-31T09:00:00Z');
const calledAt = '2026-05-02T12:00:00.000Z';
const assignment = (words = 'Fictional conversation') => {
  const buyerId = randomUUID();
  const callId = randomUUID();
  const evidence = { variableId, versionId, assignmentId: callId, buyerId, calledAt, script: fields.script, words, whatsapp: 'Private draft', dealId: '' };
  const call = { id: callId, personId: buyerId, channel: 'PHONE', outcome: 'SPOKE', calledAt, scriptEvidence: JSON.stringify(evidence) };
  const row: Enrollment = {
    callId, buyerId, versionId, calledAt, eligible: true, arm: 'free', offered: false, qualified: false, declined: false,
    collected: false, viewingId: '', travel: 0, time: 0,
  };
  return { call, row, evidence };
};
const visit = (buyerId: string) => ({
  id: randomUUID(), buyerId, status: 'NO_SHOW', startsAt: '2026-05-04T14:00:00Z', createdAt: '2026-05-02T12:15:00Z',
});
const empty = { calls: [], visits: [], links: [], deals: [], payments: [] };

describe('simulated viewing comparison', () => {
  it('keeps assignment, phone exposure, offer, pre-booking decline, no-show, sale and money distinct', () => {
    const a = assignment('');
    const b = assignment();
    const c = assignment();
    const d = assignment();
    const missed = visit(c.row.buyerId);
    const held = { ...visit(d.row.buyerId), status: 'DONE' };
    const deal = { id: randomUUID(), buyerId: d.row.buyerId, stage: 'CLOSED', dealType: 'SALE', agreedAt: '2026-05-06T09:00:00Z' };
    const proof = { ...d.evidence, dealId: deal.id };
    const payment = {
      id: randomUUID(), dealId: deal.id, purpose: 'SELLER_COMMISSION', paidAt: '2026-05-08T10:00:00Z',
      amount: { currencyCode: 'EGP', amountMicros: '3200000000' },
    };
    const studyRows: Enrollment[] = [
      a.row, { ...b.row, arm: 'paid', offered: true, declined: true },
      { ...c.row, offered: true, qualified: true, viewingId: missed.id, travel: 40, time: 25 },
      { ...d.row, arm: 'paid', offered: true, qualified: true, viewingId: held.id, collected: true, travel: 10 },
    ];
    const sources = {
      calls: [a.call, b.call, c.call, { ...d.call, scriptEvidence: JSON.stringify(proof) }],
      visits: [missed, held], deals: [deal], links: [scriptLink(proof)],
      payments: [payment, { ...payment, id: randomUUID(), purpose: 'DEPOSIT' }, { ...payment, id: randomUUID(), paidAt: '2026-06-01' }],
    };
    const run = () => compare({ ...draft, study: studyRows }, approval, sources, now);
    const report = run();
    expect(report.totals.free).toMatchObject({ eligible: 2, exposed: 1, offered: 1, qualified: 1, booked: 1, attended: 0, noShows: 1, fees: 0, travel: 40, time: 25 });
    expect(report.totals.paid).toMatchObject({ eligible: 2, exposed: 2, offered: 2, declined: 1, booked: 1, attended: 1, sales: 1, fees: 1000, commission: 3200 });
    expect(report.gaps.outside).toBe(1);
    expect(JSON.stringify(report)).not.toMatch(/Private|Fictional conversation/);
    const sameDay = { ...payment, paidAt: '2026-05-06T12:00:00.000Z' };
    const adjusted = { ...sources, payments: [
      sameDay, { ...sameDay, id: randomUUID(), purpose: 'PARTNER_PAYOUT' },
      { ...sameDay, id: randomUUID(), purpose: 'DEPOSIT' },
    ] };
    const morning = Date.parse('2026-05-06T10:00:00Z');
    expect(compare({ ...draft, study: studyRows }, approval, adjusted, morning).totals.paid)
      .toMatchObject({ fees: 1000, commission: 3200 });
    adjusted.deals = [{ ...deal, agreedAt: '2026-05-06T15:00:00Z' }];
    expect(compare({ ...draft, study: studyRows }, approval, adjusted, now).totals.paid.commission).toBe(3200);
    const correction = { id: 'edit', at: payment.paidAt, before: 800, after: 600 };
    const disputed = { ...payment, id: randomUUID(), receiptHistory: JSON.stringify([correction]) };
    const evidence = { ...sources, payments: [payment, disputed] };
    expect(compare({ ...draft, study: studyRows }, approval, evidence, now)).toMatchObject({
      gaps: { mismatched: 1 }, totals: { paid: { commission: 3200 } },
    });
    disputed.receiptHistory = JSON.stringify([{ ...correction, after: 0 }]);
    disputed.amount = { currencyCode: 'EGP', amountMicros: '0' };
    expect(compare({ ...draft, study: studyRows }, approval, evidence, now)).toMatchObject({
      gaps: { mismatched: 0 }, totals: { paid: { commission: 3200 } },
    });
    sources.payments.push(payment);
    expect(run().totals.paid.commission).toBe(0);
    sources.links = [];
    expect(run().totals.paid.sales).toBe(0);
    expect(run().gaps.missing).toBe(1);
  });

  it('excludes mismatched sources, stale assignments, duplicates and out-of-window records', () => {
    const { call, row, evidence } = assignment();
    const replay = (changes = {}) => compare({ ...draft, study: [row] }, approval, { ...empty, calls: [{ ...call, ...changes }] }, now);
    for (const changes of [{ channel: 'WHATSAPP' }, { personId: randomUUID() }, { calledAt: '2026-05-01' }, { scriptEvidence: '{}' },
      ...[{ variableId: randomUUID() }, { versionId: randomUUID() }, { script: 'Altered' }, { assignmentId: randomUUID() }]
        .map((patch) => ({ scriptEvidence: JSON.stringify({ ...evidence, ...patch }) }))]) {
      expect(replay(changes).gaps.mismatched).toBe(1);
      expect(replay(changes).records).toEqual([]);
    }
    expect(compare({ ...draft, study: [row] }, approval, empty, now).gaps.missing).toBe(1);
    const sources = { ...empty, calls: [call] };
    expect(compare({ ...draft, study: [row, row] }, approval, sources, now).gaps.duplicate).toBe(1);
    expect(compare({ ...draft, study: [row] }, approval, sources, Date.parse(calledAt) - 1).gaps.outside).toBe(1);
    const future = { ...visit(row.buyerId), startsAt: '2026-05-31T10:00:00Z' };
    const result = compare({ ...draft, study: [{ ...row, offered: true, viewingId: future.id }] }, approval, { ...sources, visits: [future] }, now);
    expect(result.totals.free.noShows).toBe(0);
    expect(result.gaps.outside).toBe(1);
    expect(compare(draft, approval, sources, now).calls).toHaveLength(1);
  });

  it('rejects hidden text, impossible fees, negative costs and unsupported variants', () => {
    const { row } = assignment();
    for (const patch of [{ words: 'private' }, { declined: true }, { collected: true }, { travel: -1 }, { time: 0.5 }, { arm: 'credit' }, { eligible: false }]) {
      expect(validEnrollment({ ...row, ...patch } as Enrollment)).toBe(false);
    }
  });

  it.each(['booking', 'decline'])('completes a pending offer exactly once with a later %s', async (outcome) => {
    const { call, row } = assignment();
    const pending = { ...row, offered: true };
    const booking = visit(row.buyerId);
    const foreign = visit(randomUUID());
    const early = { ...visit(row.buyerId), createdAt: '2026-04-30T12:00:00Z' };
    const viewer = { ...NO_ACCESS, canRead: () => true, canReadField: () => true, canUpdateField: () => true };
    let saved = { ...draft, study: [pending] };
    const updateByValueIds = vi.fn(async (_one, _many, rows) => {
      saved = JSON.parse(rows[0].value.scriptDraft);
      return [variableId];
    });
    const api = {
      readAll: async (name: string) => name === 'variables'
        ? [{ id: variableId, scriptRevision: saved.revision, scriptDraft: JSON.stringify(saved) }] : [call],
      readWhereIn: async (name: string) => name === 'viewings' ? [booking, foreign, early] : [],
      updateByValueIds,
    } as unknown as ReturnType<typeof createApi>;
    const request = { action: 'study', key, versionId, revision: draft.revision } as const;
    const finish = (patch: Partial<Enrollment>) => study(api, viewer, { ...request, enrollment: { ...pending, ...patch } });
    expect(await study(api, viewer, request)).toMatchObject({ ok: true, study: { calls: [], pending: [{ enrollment: pending }] } });
    for (const patch of [{}, { arm: 'paid' as const, declined: true }, { qualified: true, declined: true },
      { viewingId: foreign.id }, { viewingId: early.id }, { buyerId: randomUUID(), declined: true }]) {
      expect(await finish(patch)).toEqual({ ok: false });
    }
    const booked = outcome === 'booking';
    const resolution = { declined: !booked, viewingId: booked ? booking.id : '', travel: booked ? 10 : 0 };
    expect(await finish(resolution)).toMatchObject({
      ok: true, study: { pending: [], totals: { free: { eligible: 1, offered: 1, booked: Number(booked), declined: Number(!booked) } } },
    });
    expect(saved.study).toEqual([{ ...pending, ...resolution }]);
    expect(await finish(resolution)).toEqual({ ok: false });
    expect(await study(api, viewer, { ...request, revision: saved.revision, enrollment: saved.study[0] })).toEqual({ ok: false });
    expect(updateByValueIds).toHaveBeenCalledTimes(1);
  });

  it('saves under the current private revision, reloads and denies unauthorized reads', async () => {
    const { call, row } = assignment();
    const viewer = { ...NO_ACCESS, canRead: () => true, canReadField: () => true, canUpdateField: () => true };
    let saved = { id: variableId, scriptRevision: draft.revision, scriptDraft: JSON.stringify(draft) };
    const readAll = vi.fn(async (name: string) => name === 'variables' ? [saved] : [call]);
    const updateByValueIds = vi.fn(async (_one, _many, rows) => {
      saved = { ...saved, ...rows[0].value };
      return [variableId];
    });
    const api = { readAll, readWhereIn: async () => [], updateByValueIds } as unknown as ReturnType<typeof createApi>;
    const request = { action: 'study', key, versionId, revision: draft.revision } as const;
    expect(await study(api, NO_ACCESS, request)).toEqual({ ok: false });
    for (const field of [DEAL_PAYMENT.field.receiptHistory, DEAL.field.partnerTermsHistory]) {
      expect(await study(api, { ...viewer, canReadField: (_, id) => id !== field }, request)).toEqual({ ok: false });
    }
    expect(readAll).not.toHaveBeenCalled();
    expect(await study(api, viewer, { ...request, enrollment: row })).toMatchObject({ ok: true, study: { records: [row] } });
    expect(await study(api, viewer, { ...request, enrollment: row })).toEqual({ ok: false });
    const latest = { ...request, revision: saved.scriptRevision };
    expect(await study(api, viewer, latest)).toMatchObject({ ok: true, study: { records: [row] } });
    expect(await study(api, viewer, { ...latest, enrollment: row })).toEqual({ ok: false });
    expect(updateByValueIds).toHaveBeenCalledTimes(1);
    expect(updateByValueIds).toHaveBeenCalledWith('Variable', 'Variables', expect.any(Array), expect.any(Function), expect.stringContaining(draft.revision));
    expect(JSON.stringify(await manageScripts(api, viewer, { action: 'list' }))).not.toContain(row.callId);
    expect(revise({ key, revision: latest.revision, action: 'import', selected: { type: 'edited' } }, JSON.parse(saved.scriptDraft))?.study).toEqual([row]);
  });
});
