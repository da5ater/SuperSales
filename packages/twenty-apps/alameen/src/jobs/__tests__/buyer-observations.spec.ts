import { expect, it } from 'vitest';

import { CALL, DEAL, DEAL_PAYMENT, DEAL_VARIABLE, OPS_EVENT, PERSON, uid, VIEWING } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { canMeasureFunnel, paymentObservations, readFunnel } from 'src/jobs/buyer-observations';
import { STANDARD } from 'src/make-it-ours/state';
import { NO_ACCESS } from 'src/roles/viewer';

const now = new Date('2026-12-10T12:00:00Z');
const first = '2026-12-01T10:00:00.000Z';
const second = '2026-12-02T10:00:00.000Z';
const future = '2026-12-11T10:00:00.000Z';
const buyer = { id: 'hala', name: { firstName: 'Hala' }, buyerStage: 'QUALIFIED', sellerStage: 'LISTED' };

const report = (records: Record<string, object[]>, blocked: string[] = [], reads: string[] = [], asOf = now) => {
  const read = async <T>(plural: string): Promise<T[]> => {
    reads.push(plural);
    return (records[plural] ?? []) as T[];
  };
  return readFunnel({ readAll: read, readWhereIn: read }, {
    ...NO_ACCESS, canRead: (id) => !blocked.includes(id), canReadField: (_, id) => !blocked.includes(id),
  }, asOf);
};

it('uses buyer changes once across a merge, while sellers still use the live snapshot', async () => {
  const stage = {
    id: 'qualified', eventType: 'crm.lead.stage_changed', subjectId: 'old', occurredAt: first,
    payload: { v: 1, side: 'buyer', from: 'STARTED', to: 'QUALIFIED' },
  };
  const { rates, history } = await report({
    people: [buyer],
    opsEvents: [
      stage, stage, { ...stage, id: 'seller', payload: { ...stage.payload, side: 'seller' } },
      { id: 'merge', eventType: 'crm.person.merged', subjectId: 'hala', occurredAt: second, payload: { v: 1, duplicateId: 'old' } },
    ],
  });
  expect(history?.buyers).toMatchObject([{ id: 'hala', observations: [
    { evidenceId: 'qualified', entityId: 'hala', occurredAt: first, status: 'QUALIFIED', provenance: 'recorded' },
  ] }]);
  expect(history?.coverage.transitions).toBe(1);
  expect(rates?.buyer[0]).toMatchObject({ reached: 0, rate: null });
  expect(rates?.sellerTotal).toMatchObject({ reached: 1, advanced: 1 });
  expect(rates?.close).toMatchObject({ decided: 0, rate: null });
});

it.each([first, second])('keeps the edit but excludes an unattributed initial stage after a merge or retry at %s', async (at) => {
  const copy = {
    id: 'copy', eventType: 'crm.lead.stage_changed', subjectId: buyer.id, occurredAt: first, actorId: null,
    payload: { v: 1, side: 'buyer', from: null, to: 'QUALIFIED' },
  };
  const merge = {
    id: 'merge', eventType: 'crm.person.merged', subjectId: buyer.id, occurredAt: at,
    payload: { v: 1, duplicateId: 'old' },
  };
  const copied = await report({ people: [buyer], opsEvents: [copy, merge] });
  expect(copied.history?.coverage).toMatchObject({ transitions: 0, unknown: 1 });
  expect(copied.history?.buyers[0].observations).toMatchObject([
    { evidenceId: copy.id, status: 'QUALIFIED', occurredAt: first, provenance: 'unknown' },
  ]);
  const member = { ...copy, id: 'member', actorId: 'agent', occurredAt: second };
  const changed = await report({ people: [buyer], opsEvents: [merge, member, copy, copy] });
  expect(changed.history?.coverage).toMatchObject({ transitions: 1, unknown: 1 });
  expect(changed.history?.buyers[0].observations).toMatchObject([
    { evidenceId: copy.id, provenance: 'unknown' },
    { evidenceId: member.id, provenance: 'recorded' },
  ]);
});

it('keeps historical attendance separate from a future booking, close and dated cash', async () => {
  const flat = { id: 'flat', buyerId: 'flat-buyer', status: 'DONE', startsAt: first };
  const { history } = await report({
    people: [{ id: 'flat-buyer' }, { id: 'land-buyer' }],
    viewings: [flat, { id: 'land', buyerId: 'land-buyer', status: 'BOOKED', startsAt: future }],
    opsEvents: [{
      id: 'held', eventType: 'crm.viewing.status', subjectId: 'flat-buyer', occurredAt: second,
      payload: { v: 1, viewingId: 'flat', status: 'DONE', statusChanged: true, startsAt: first },
    }],
    deals: [{ id: 'sale', buyerId: 'land-buyer', stage: 'CLOSED', agreedAt: first, buyerExpected: egpMoney(40000) }],
    dealPayments: [
      { id: 'fee', dealId: 'sale', paidAt: second, purpose: 'BUYER_COMMISSION', amount: egpMoney(40000) },
      { id: 'deposit', dealId: 'sale', paidAt: second, purpose: 'DEPOSIT', amount: egpMoney(100000) },
    ],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'attendance', entityId: 'flat', evidenceId: 'held', occurredAt: second, scheduledAt: first },
  ]);
  const land = history?.buyers[1].observations ?? [];
  expect(land.map((row) => row.kind).sort()).toEqual(['booking', 'close', 'deal', 'deposit', 'obligation', 'receipt']);
  expect(land.find((row) => row.kind === 'booking')).toMatchObject({ scheduledAt: future, occurredAt: null });
  expect(land.find((row) => row.kind === 'close')).toMatchObject({ status: 'CLOSED', occurredAt: null, provenance: 'unknown' });
  expect(land.find((row) => row.kind === 'receipt')).toMatchObject({ entityId: 'fee', amountMicros: 40000000000, currency: 'EGP' });
  expect(land.find((row) => row.kind === 'deposit')).toMatchObject({ entityId: 'deposit', amountMicros: 100000000000 });
});

it('uses the scheduled date only for a derived past visit and never upgrades a premature completion', async () => {
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [
      { buyerId: 'one', id: 'past', status: 'DONE', startsAt: first, updatedAt: second },
      { buyerId: 'one', id: 'early', status: 'DONE', startsAt: second },
      { buyerId: 'one', id: 'later', status: 'DONE', startsAt: future },
    ],
    opsEvents: [{
      id: 'premature', eventType: 'crm.viewing.created', subjectId: 'one', occurredAt: first,
      payload: { v: 1, viewingId: 'early', status: 'DONE', startsAt: second },
    }],
  });
  expect(history?.buyers[0].observations.filter((row) => row.kind === 'attendance')).toMatchObject([
    { entityId: 'past', occurredAt: first, provenance: 'derived' },
  ]);
});

it('omits unreadable sources while preserving visible dated decisions and the unknown stage snapshot', async () => {
  const reads: string[] = [];
  const { rates, history } = await report({
    people: [buyer],
    calls: [
      { id: 'a', personId: 'hala', outcome: 'BOOKED', calledAt: null },
      { id: 'b', personId: 'hala', outcome: 'NOT_INTERESTED', calledAt: first },
    ],
  }, [OPS_EVENT.object, VIEWING.field.startsAt, DEAL.object], reads);
  expect(reads.sort()).toEqual(['calls', 'people']);
  expect(rates?.close).toMatchObject({ decided: 1, won: 0, rate: 0 });
  expect(history?.buyers[0].observations.find((row) => row.kind === 'stage')).toMatchObject({
    status: 'QUALIFIED', occurredAt: null, provenance: 'unknown',
  });
  expect(history?.coverage.transitions).toBe(0);
});

it('checks source permissions before requesting any restricted object or field', async () => {
  for (const denied of [STANDARD.person.fields.name, PERSON.buyerStage, PERSON.sellerStage, CALL.field.calledAt, CALL.field.person, CALL.field.outcome]) {
    const reads: string[] = [];
    expect(await report({}, [denied], reads)).toEqual({ history: null, rates: null });
    expect(reads).toEqual([]);
  }
  for (const denied of [DEAL.field.buyer, DEAL_PAYMENT.object, DEAL_PAYMENT.field.amount, DEAL_PAYMENT.field.purpose, DEAL_PAYMENT.field.paidAt,
    DEAL_PAYMENT.field.receiptHistory, DEAL.field.partnerTermsHistory]) {
    const reads: string[] = [];
    await report({}, [denied, OPS_EVENT.field.payload], reads);
    expect(reads).not.toContain('dealPayments');
    expect(reads).not.toContain('opsEvents');
  }
});

const correction = { id: 'fix', at: second, before: 40000, after: 30000 };
const fee = {
  id: 'fee', dealId: 'sale', purpose: 'BUYER_COMMISSION' as const, amount: egpMoney(30000), paidAt: first,
  receiptHistory: JSON.stringify([correction]),
};

it('reads serialized receipt changes in order, deduplicating by payment and change together', async () => {
  const reversed = {
    ...fee, amount: egpMoney(0),
    receiptHistory: JSON.stringify([correction, { id: 'cancel', at: second, before: 30000, after: 0 }]),
  };
  const { history } = await report({
    people: [buyer], deals: [{ id: 'sale', buyerId: buyer.id, stage: 'AGREED', agreedAt: first }],
    dealPayments: [reversed, reversed, { ...fee, id: 'other' }],
  });
  expect(history?.buyers[0].observations.filter((row) => row.entity === 'dealPayment')).toMatchObject([
    { kind: 'receipt', evidenceId: 'fee', occurredAt: first, amountMicros: 40000000000 },
    { kind: 'receipt', evidenceId: 'other', occurredAt: first, amountMicros: 40000000000 },
    { kind: 'correction', evidenceId: 'fee:fix', occurredAt: second, amountMicros: 30000000000, correctionOf: 'fee' },
    { kind: 'correction', evidenceId: 'fee:cancel', occurredAt: second, amountMicros: 0, correctionOf: 'fee' },
    { kind: 'correction', evidenceId: 'other:fix', occurredAt: second, amountMicros: 30000000000, correctionOf: 'other' },
  ]);
});

it.each([false, true])('requests and exposes the trail only with exact field access (%s)', async (allowed) => {
  const records: Record<string, object[]> = {
    people: [buyer], deals: [{ id: 'sale', buyerId: buyer.id, stage: 'AGREED', agreedAt: first }], dealPayments: [fee],
  };
  const read = async <T>(plural: string, fields: string): Promise<T[]> => {
    if (plural === 'dealPayments') expect(fields.includes('receiptHistory')).toBe(allowed);
    return (records[plural] ?? []) as T[];
  };
  const { history } = await readFunnel({ readAll: read, readWhereIn: read }, {
    ...NO_ACCESS, canRead: () => true,
    canReadField: (object, field) => allowed || object !== DEAL_PAYMENT.object || field !== DEAL_PAYMENT.field.receiptHistory,
  }, now);
  const payments = history?.buyers[0].observations.filter((row) => row.entity === 'dealPayment');
  expect(payments?.map((row) => row.amountMicros)).toEqual(allowed ? [40000000000, 30000000000] : []);
});

it.each([second, now.toISOString()])('keeps a noon picker receipt before its morning correction as of %s', async (at) => {
  const noon = '2026-12-02T12:00:00.000Z';
  const { history } = await report({
    people: [buyer], deals: [{ id: 'sale', buyerId: buyer.id, stage: 'AGREED', agreedAt: first }],
    dealPayments: [{ ...fee, paidAt: noon }, { ...fee, id: 'later', paidAt: '2026-12-11T12:00:00Z', receiptHistory: null }],
  }, [], [], new Date(at));
  expect(history?.buyers[0].observations.filter((row) => row.entity === 'dealPayment')).toMatchObject([
    { kind: 'receipt', occurredAt: noon, amountMicros: 40000000000 },
    { kind: 'correction', occurredAt: second, amountMicros: 30000000000 },
  ]);
});

it('preserves a disputed payment link without treating the disputed amount as cash', () => {
  for (const receiptHistory of [
    'broken', JSON.stringify([correction, correction]), JSON.stringify([{ ...correction, at: null }]),
    JSON.stringify([{ ...correction, after: 20000 }]), JSON.stringify([{ ...correction, at: future }]),
  ]) {
    const rows = paymentObservations('buyer', { ...fee, receiptHistory }, now.getTime());
    expect(rows).toMatchObject([{ kind: 'payment', entityId: fee.id, occurredAt: first, provenance: 'unknown', status: 'DISPUTED' }]);
    expect(rows[0].amountMicros).toBeUndefined();
  }
  for (const currencyCode of [null, 'USD']) {
    expect(paymentObservations('buyer', { ...fee, receiptHistory: null, amount: { ...fee.amount, currencyCode } })).toMatchObject([
      { kind: 'receipt', currency: currencyCode, amountMicros: 30000000000 },
    ]);
  }
  expect(paymentObservations('buyer', { ...fee, paidAt: null })).toMatchObject([
    { kind: 'receipt', provenance: 'unknown', occurredAt: null },
    { kind: 'correction', occurredAt: second },
  ]);
});

it('withholds measured rates when a denominator source is hidden', () => {
  for (const denied of [CALL.field.person, VIEWING.field.status, DEAL.field.buyer, OPS_EVENT.field.payload, PERSON.buyerStage]) {
    expect(canMeasureFunnel({ ...NO_ACCESS, canRead: () => true, canReadField: (_, id) => id !== denied })).toBe(false);
  }
});

it('keeps the original booking and dates a reschedule without counting a second booking', async () => {
  const payload = { v: 1, viewingId: 'stop', buyerId: 'one', status: 'BOOKED', startsAt: second };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [{ id: 'stop', buyerId: 'one', status: 'BOOKED', startsAt: future }],
    opsEvents: [
      { id: 'moved', eventType: 'crm.viewing.status', subjectId: 'one', occurredAt: second,
        payload: { ...payload, startsAt: future, statusChanged: false } },
      { id: 'booked', eventType: 'crm.viewing.created', subjectId: 'one', occurredAt: first, payload },
    ],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'booking', evidenceId: 'booked', scheduledAt: second, occurredAt: first, provenance: 'recorded' },
    { kind: 'viewing', evidenceId: 'moved', scheduledAt: future, occurredAt: second, provenance: 'recorded' },
  ]);
});

it('dates the first recorded reschedule and keeps the legacy booking undated on replay', async () => {
  const moved = {
    id: 'moved', eventType: 'crm.viewing.status', subjectId: 'one', occurredAt: second,
    payload: { v: 1, viewingId: 'stop', buyerId: 'one', status: 'BOOKED', startsAt: future, statusChanged: false },
  };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [{ id: 'stop', buyerId: 'one', status: 'BOOKED', startsAt: future }],
    opsEvents: [moved, moved],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'viewing', evidenceId: 'moved', scheduledAt: future, occurredAt: second, provenance: 'recorded' },
    { kind: 'booking', evidenceId: 'stop', scheduledAt: future, occurredAt: null, provenance: 'unknown' },
  ]);
});

it('records a confirmation once without turning it into another booking', async () => {
  const booked = {
    id: 'booked', eventType: 'crm.viewing.created', subjectId: 'one', occurredAt: first,
    payload: { v: 1, viewingId: 'stop', buyerId: 'one', status: 'BOOKED', startsAt: future, statusChanged: true },
  };
  const confirmed = {
    id: 'confirmed', eventType: 'crm.viewing.status', subjectId: 'one', occurredAt: second,
    payload: { ...booked.payload, status: 'CONFIRMED' },
  };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [{ id: 'stop', buyerId: 'one', status: 'CONFIRMED', startsAt: future }],
    opsEvents: [confirmed, booked, booked, confirmed],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'booking', evidenceId: 'booked', occurredAt: first, status: 'BOOKED' },
    { kind: 'viewing', evidenceId: 'confirmed', occurredAt: second, status: 'CONFIRMED' },
  ]);
});

it('counts one booking through confirmation, rescheduling and cancellation on replay', async () => {
  const payload = { v: 1, viewingId: 'stop', buyerId: 'one', status: 'BOOKED', startsAt: future, statusChanged: true };
  const update = { eventType: 'crm.viewing.status', subjectId: 'one' };
  const booked = { id: 'booked', eventType: 'crm.viewing.created', subjectId: 'one', occurredAt: first, payload };
  const confirmed = { ...update, id: 'confirmed', occurredAt: second, payload: { ...payload, status: 'CONFIRMED' } };
  const startsAt = '2026-12-12T10:00:00.000Z';
  const moved = { ...update, id: 'moved', occurredAt: '2026-12-03T10:00:00.000Z', payload: { ...payload, startsAt } };
  const cancelled = { ...update, id: 'cancelled', occurredAt: '2026-12-04T10:00:00.000Z', payload: { ...payload, startsAt, status: 'CANCELLED' } };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [{ id: 'stop', buyerId: 'one', status: 'CANCELLED', startsAt }],
    opsEvents: [cancelled, booked, moved, confirmed, booked, moved, confirmed, cancelled],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'booking', evidenceId: 'booked', scheduledAt: future, occurredAt: first },
    { kind: 'viewing', evidenceId: 'confirmed', status: 'CONFIRMED' },
    { kind: 'viewing', evidenceId: 'moved', status: 'BOOKED', scheduledAt: startsAt },
    { kind: 'viewing', evidenceId: 'cancelled', status: 'CANCELLED' },
  ]);
});

it.each([
  { initial: 'BOOKED', final: 'DONE', kind: 'attendance' },
  { initial: 'CONFIRMED', final: 'CANCELLED', kind: 'viewing' },
])('keeps the undated legacy booking after $initial changes to $final', async ({ initial, final, kind }) => {
  const payload = { v: 1, viewingId: 'stop', buyerId: 'one', startsAt: second };
  const update = { eventType: 'crm.viewing.status', subjectId: 'one' };
  const edit = { ...update, id: 'edit', occurredAt: first, payload: { ...payload, status: initial, statusChanged: initial === 'CONFIRMED' } };
  const end = { ...update, id: 'end', occurredAt: second, payload: { ...payload, status: final, statusChanged: true } };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [{ id: 'stop', buyerId: 'one', status: final, startsAt: second }],
    opsEvents: [end, edit, edit, end],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'viewing', evidenceId: 'edit', occurredAt: first, status: initial },
    { kind, evidenceId: 'end', occurredAt: second, status: final },
    { kind: 'booking', evidenceId: 'stop', scheduledAt: second, occurredAt: null, provenance: 'unknown' },
  ]);
});

it.each([
  { previousStatus: 'BOOKED', status: 'DONE', startsAt: first, kind: 'attendance' },
  { previousStatus: 'BOOKED', status: 'CANCELLED', startsAt: first, kind: 'viewing' },
  { previousStatus: 'CONFIRMED', status: 'BOOKED', startsAt: future, kind: 'viewing' },
])('keeps a legacy booking when the journal starts with $previousStatus to $status', async ({ previousStatus, status, startsAt, kind }) => {
  const change = {
    id: 'change', eventType: 'crm.viewing.status', subjectId: 'one', occurredAt: second,
    payload: { v: 1, viewingId: 'stop', buyerId: 'one', previousStatus, previousStartsAt: first, status, startsAt, statusChanged: true },
  };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [{ id: 'stop', buyerId: 'one', status, startsAt }],
    opsEvents: [change, change],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind, evidenceId: 'change', status, scheduledAt: startsAt, occurredAt: second },
    { kind: 'booking', evidenceId: 'stop', status: previousStatus, scheduledAt: first, occurredAt: null, provenance: 'unknown' },
  ]);
});

it('keeps one undated booking across a merge-only edit and a later cancellation', async () => {
  const payload = { v: 1, viewingId: 'stop', buyerId: 'keeper', previousStatus: 'BOOKED', previousStartsAt: future, startsAt: future };
  const update = { eventType: 'crm.viewing.status', subjectId: 'keeper' };
  const repoint = { ...update, id: 'repoint', occurredAt: first,
    payload: { ...payload, previousBuyerId: 'old', status: 'BOOKED', statusChanged: false } };
  const merge = { id: 'merge', eventType: 'crm.person.merged', subjectId: 'keeper', occurredAt: first, payload: { v: 1, duplicateId: 'old' } };
  const visit = { id: 'stop', buyerId: 'keeper', startsAt: future };
  const before = await report({
    people: [{ id: 'keeper' }], viewings: [{ ...visit, status: 'BOOKED' }], opsEvents: [repoint, merge],
  });
  const booking = { kind: 'booking', evidenceId: 'stop', scheduledAt: future, occurredAt: null, provenance: 'unknown' };
  expect(before.history?.buyers[0].observations).toMatchObject([booking]);
  const after = await report({
    people: [{ id: 'keeper' }], viewings: [{ ...visit, status: 'CANCELLED' }],
    opsEvents: [repoint, merge, { ...update, id: 'cancel', occurredAt: second,
      payload: { ...payload, status: 'CANCELLED', statusChanged: true } }],
  });
  expect(after.history?.buyers[0].observations).toMatchObject([{ kind: 'viewing', evidenceId: 'cancel' }, booking]);
});

it.each(['other', null])('does not give a new owner a prior booking from %s', async (previousBuyerId) => {
  const { history } = await report({
    people: [{ id: 'one' }, { id: 'other' }],
    viewings: [{ id: 'stop', buyerId: 'one', status: 'CANCELLED', startsAt: future }],
    opsEvents: [{
      id: 'change', eventType: 'crm.viewing.status', subjectId: 'one', occurredAt: second,
      payload: { v: 1, viewingId: 'stop', buyerId: 'one', previousBuyerId, previousStatus: 'BOOKED', previousStartsAt: first,
        status: 'CANCELLED', startsAt: future, statusChanged: true },
    }],
  });
  expect(history?.buyers[0].observations).toMatchObject([{ kind: 'viewing', evidenceId: 'change', occurredAt: second }]);
});

it.each([true, false])('requires journal access and a plausible last edit for derived attendance, journal=%s', async (journal) => {
  const view = { buyerId: 'one', status: 'DONE', startsAt: second };
  const { history } = await report({
    people: [{ id: 'one' }],
    viewings: [
      { ...view, id: 'early', updatedAt: first },
      { ...view, id: 'unknown', updatedAt: null },
      { ...view, id: 'held', updatedAt: second },
    ],
  }, journal ? [] : [OPS_EVENT.object]);
  expect(history?.buyers[0].observations.filter((row) => row.kind === 'attendance')).toMatchObject(journal ? [
    { entityId: 'held', occurredAt: second, provenance: 'derived' },
  ] : []);
});

it('never promotes a premature DONE to attendance as time passes after a merge', async () => {
  const { history } = await report({
    people: [{ id: 'keeper' }, { id: 'old', mergedIntoId: 'keeper', deletedAt: first }],
    viewings: [{ id: 'stop', buyerId: 'keeper', status: 'DONE', startsAt: second, updatedAt: second }],
    opsEvents: [{
      id: 'early', eventType: 'crm.viewing.status', subjectId: 'keeper', occurredAt: first,
      payload: { v: 1, viewingId: 'stop', buyerId: 'keeper', previousBuyerId: 'old', status: 'DONE', startsAt: second, statusChanged: false },
    }],
  });
  expect(history?.buyers[0].observations).toMatchObject([{ kind: 'viewing', occurredAt: null, provenance: 'unknown' }]);
});

it('keeps derived attendance when a merge chain repoints a completed visit that predates the journal', async () => {
  const { history } = await report({
    people: [{ id: 'keeper' }, { id: 'middle', mergedIntoId: 'keeper', deletedAt: second }],
    viewings: [{ id: 'stop', buyerId: 'keeper', status: 'DONE', startsAt: first, updatedAt: second }],
    opsEvents: [
      { id: 'repoint', eventType: 'crm.viewing.status', subjectId: 'keeper', occurredAt: second,
        payload: { v: 1, viewingId: 'stop', buyerId: 'keeper', previousBuyerId: 'old', status: 'DONE', startsAt: first, statusChanged: false } },
      { id: 'merge', eventType: 'crm.person.merged', subjectId: 'middle', occurredAt: second, payload: { v: 1, duplicateId: 'old' } },
    ],
  });
  expect(history?.buyers).toMatchObject([{ id: 'keeper', observations: [
    { kind: 'attendance', entityId: 'stop', scheduledAt: first, occurredAt: first, provenance: 'derived' },
  ] }]);
});

it.each([{}, { previousBuyerId: 'unrelated' }, { previousBuyerId: null }])(
  'keeps attendance unknown when a keeper receives a visit with no matching merge evidence %j', async (change) => {
    const { history } = await report({
      people: [{ id: 'keeper' }],
      viewings: [{ id: 'stop', buyerId: 'keeper', status: 'DONE', startsAt: first, updatedAt: second }],
      opsEvents: [
        { id: 'reassign', eventType: 'crm.viewing.status', subjectId: 'keeper', occurredAt: second,
          payload: { v: 1, viewingId: 'stop', buyerId: 'keeper', status: 'DONE', startsAt: first, statusChanged: false, ...change } },
        { id: 'merge', eventType: 'crm.person.merged', subjectId: 'keeper', occurredAt: second, payload: { v: 1, duplicateId: 'old' } },
      ],
    });
    expect(history?.buyers[0].observations).toMatchObject([{ kind: 'viewing', provenance: 'unknown', occurredAt: null }]);
  },
);

it('retains recorded attendance when the journal person link still points to the merged buyer', async () => {
  const { history } = await report({
    people: [{ id: 'keeper' }],
    viewings: [{ id: 'stop', buyerId: 'keeper', status: 'DONE', startsAt: first, updatedAt: second }],
    opsEvents: [
      { id: 'held', eventType: 'crm.viewing.created', subjectId: 'old', personId: 'old', occurredAt: first,
        payload: { v: 1, viewingId: 'stop', buyerId: 'old', status: 'DONE', startsAt: first } },
      { id: 'merge', eventType: 'crm.person.merged', subjectId: 'keeper', occurredAt: second, payload: { v: 1, duplicateId: 'old' } },
    ],
  });
  expect(history?.buyers[0].observations).toMatchObject([
    { kind: 'attendance', evidenceId: 'held', buyerId: 'keeper', occurredAt: first, provenance: 'recorded' },
  ]);
});

it('does not give a keeper attendance for an unrelated buyer reassignment at the same time', async () => {
  const payload = { v: 1, viewingId: 'stop', status: 'DONE', startsAt: first };
  const { history } = await report({
    people: [{ id: 'keeper' }, { id: 'unrelated' }],
    viewings: [{ id: 'stop', buyerId: 'keeper', status: 'DONE', startsAt: first, updatedAt: second }],
    opsEvents: [
      { id: 'held', eventType: 'crm.viewing.created', subjectId: 'unrelated', occurredAt: first, payload },
      { id: 'reassign', eventType: 'crm.viewing.status', subjectId: 'keeper', occurredAt: second,
        payload: { ...payload, buyerId: 'keeper', statusChanged: false } },
      { id: 'merge', eventType: 'crm.person.merged', subjectId: 'keeper', occurredAt: second, payload: { v: 1, duplicateId: 'old' } },
    ],
  });
  expect(history?.buyers).toMatchObject([{ id: 'keeper', observations: [{ kind: 'viewing', provenance: 'unknown', occurredAt: null }] }]);
});

it('does not transfer a completed visit when the buyer or appointment changes', async () => {
  const payload = { v: 1, viewingId: 'stop', status: 'DONE', startsAt: first };
  const { history } = await report({
    people: [{ id: 'new' }, { id: 'previous' }],
    viewings: [{ id: 'stop', buyerId: 'new', status: 'DONE', startsAt: second }],
    opsEvents: [
      { id: 'held', eventType: 'crm.viewing.created', subjectId: 'previous', occurredAt: first, payload },
      { id: 'edit', eventType: 'crm.viewing.status', subjectId: 'new', occurredAt: second,
        payload: { ...payload, startsAt: second, statusChanged: false } },
    ],
  });
  expect(history?.buyers).toMatchObject([{ id: 'new', observations: [{ kind: 'viewing', provenance: 'unknown', occurredAt: null }] }]);
});

it('shows an authorized scheduled commission date while keeping old and hidden dates out of measured history', async () => {
  const deal = { id: 'sale', buyerId: buyer.id, stage: 'CLOSED', agreedAt: first };
  const records = { people: [buyer], deals: [{ ...deal, collectionDueDate: '2027-01-03' }] };
  const visible = await report(records);
  const hidden = await report(records, [DEAL.field.collectionDueDate]);
  const original = await report({ people: [buyer], deals: [deal] });
  const dates = (result: typeof visible) => result.history?.buyers[0].observations.filter((row) => row.kind === 'due');
  expect(dates(visible)).toMatchObject([{
    entity: 'deal', entityId: deal.id, occurredAt: '2027-01-03T12:00:00.000Z', provenance: 'recorded',
  }]);
  expect(dates(hidden)).toEqual([]);
  expect(dates(original)).toEqual([]);
  expect(visible.rates).toEqual(original.rates);
  expect(visible.history?.coverage).toEqual(original.history?.coverage);
});

it('counts a single assignment and separates spoken words from a simulated handoff', async () => {
  const id = uid('sample.call');
  const personId = uid('sample.buyer');
  const versionId = uid('sample.version');
  const evidence = {
    assignmentId: id, buyerId: personId, variableId: uid('sample.variable'), versionId, calledAt: first,
    script: 'Visit?', words: 'Would you like a tour?', whatsapp: 'Sample directions', dealId: uid('sample.deal'),
  };
  const call = { id, personId, calledAt: first, outcome: 'SPOKE', scriptEvidence: JSON.stringify(evidence) };
  const people = [{ ...buyer, id: personId }];
  const records = { people, calls: [call, call] };
  const rows = (await report(records)).history?.buyers[0].observations;
  expect(rows?.filter((row) => row.assignmentId)).toMatchObject([
    { kind: 'assignment', versionId, evidence: { ...evidence, dealId: '' } },
    { kind: 'exposure', versionId, channel: 'PHONE', simulated: false },
    { kind: 'exposure', versionId, channel: 'WHATSAPP', simulated: true },
  ]);
  const link = {
    id: uid('script-deal.' + id), name: 'نسخة · Version ' + versionId + ' · مكالمة · Call ' + id,
    variableId: evidence.variableId, dealId: evidence.dealId, shown: true,
  };
  const linkedDeal = async (dealVariables: object[], blocked: string[] = []) => {
    const deals = [{ id: evidence.dealId, buyerId: personId, stage: 'AGREED', agreedAt: second }];
    const { history } = await report({ ...records, deals, dealVariables }, blocked);
    return history?.buyers[0].observations.find((row) => row.kind === 'assignment')?.evidence?.dealId;
  };
  expect(await linkedDeal([])).toBe('');
  expect(await linkedDeal([{ ...link, shown: false }])).toBe('');
  expect(await linkedDeal([{ ...link, name: 'Other version' }])).toBe('');
  expect(await linkedDeal([link], [DEAL_VARIABLE.field.name])).toBe('');
  expect(await linkedDeal([link])).toBe(evidence.dealId);
  for (const denied of ['call.scriptEvidence', 'variable.scriptDraft', 'variable.scriptRevision']) {
    const restricted = await report(records, [uid(denied)]);
    expect(restricted.history?.buyers[0].observations.map((row) => row.kind)).toEqual(['call', 'stage']);
    const reads: string[] = [];
    const financial = await report({
      ...records, dealVariables: [link], dealPayments: [fee],
      deals: [{ id: fee.dealId, buyerId: personId, stage: 'AGREED', agreedAt: first, collectionDueDate: '2026-12-09' }],
    }, [uid(denied)], reads);
    expect(reads).not.toContain('dealVariables');
    expect(JSON.stringify(financial)).not.toContain(evidence.words);
    expect(financial.history?.buyers[0].observations.map((row) => row.kind)).toEqual([
      'call', 'deal', 'receipt', 'correction', 'due', 'stage',
    ]);
  }
  const missed = { ...call, outcome: 'NO_ANSWER', scriptEvidence: JSON.stringify({ ...evidence, words: '', whatsapp: '' }) };
  const { history } = await report({ people, calls: [missed] });
  expect(history?.buyers[0].observations.map((row) => row.kind)).toEqual(['assignment', 'call', 'stage']);
  for (const scriptEvidence of ['bad', JSON.stringify({ ...evidence, buyerId: uid('someone.else') }), JSON.stringify({ ...evidence, calledAt: '0' })]) {
    const invalid = await report({ people, calls: [{ ...call, scriptEvidence }] });
    expect(invalid.history?.buyers[0].observations.map((row) => row.kind)).toEqual(['call', 'stage']);
  }
});
