import { describe, expect, it } from 'vitest';

import { buyerHistory, type BuyerObservation, type HistoryPerson } from 'src/jobs/buyer-history';

const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();
const now = new Date(day(10));
const hala: HistoryPerson = {
  id: 'hala', name: { firstName: 'Hala', lastName: 'Ali' }, buyerStage: 'QUALIFIED', deletedAt: null, mergedIntoId: null,
};
const stage = (date: number, status: string, from: string | null = null, buyerId = hala.id): BuyerObservation => ({
  kind: 'stage', buyerId, entity: 'person', entityId: buyerId, evidenceId: `change-${date}-${status}`,
  occurredAt: day(date), from, status, provenance: 'recorded',
});
const call = (entityId: string, status: string, occurredAt: string | null): BuyerObservation => ({
  kind: 'call', buyerId: hala.id, entity: 'call', entityId, evidenceId: entityId, status, occurredAt, provenance: 'recorded',
});

describe('buyerHistory', () => {
  it('keeps today’s disputed payment visible before noon but excludes tomorrow’s', () => {
    const today: BuyerObservation = {
      kind: 'payment', buyerId: hala.id, entity: 'dealPayment', entityId: 'a', evidenceId: 'a',
      status: 'DISPUTED', occurredAt: '2026-01-10T12:00:00.000Z', provenance: 'unknown',
    };
    const tomorrow = { ...today, entityId: 'b', evidenceId: 'b', occurredAt: '2026-01-11T12:00:00.000Z' };
    const history = buyerHistory([{ ...hala, buyerStage: null }], [today, tomorrow], new Map(), now);
    expect(history.buyers[0].observations).toEqual([today]);
  });

  it('keeps recurring transitions through replay, a purged duplicate and a second merge', () => {
    const duplicate = { ...hala, id: 'duplicate', mergedIntoId: hala.id, deletedAt: day(8) };
    const merges = new Map([['purged', duplicate.id]]);
    const events = [
      stage(1, 'STARTED', null, 'purged'), stage(2, 'QUALIFIED', 'STARTED', duplicate.id),
      stage(3, 'LOST', 'QUALIFIED'), stage(4, 'QUALIFIED', 'LOST'), stage(5, 'LOST', 'QUALIFIED'),
      stage(6, 'QUALIFIED', 'LOST'), stage(7, 'DEAL', 'QUALIFIED'),
    ];
    const keeper = { ...hala, buyerStage: 'DEAL' };
    const history = buyerHistory([duplicate, keeper], [...events, ...events].reverse(), merges, now);
    expect(history).toEqual(buyerHistory([keeper, duplicate], events, merges, now));
    expect(history.coverage).toEqual({ buyers: 1, transitions: 7, start: day(1), end: day(10), unknown: 0, excluded: 0, undatedBuyers: 0 });
    expect(history.buyers).toEqual([{
      id: hala.id, name: 'Hala Ali', observations: events.map((event) => ({ ...event, entityId: hala.id, buyerId: hala.id })),
    }]);
    expect(history.steps[0]).toMatchObject({ reached: 1, advanced: 1, rate: 1 });
    expect(history.steps[1]).toMatchObject({ reached: 1, advanced: 0, rate: 0 });
    expect(history.total).toMatchObject({ reached: 1, advanced: 1, rate: 1 });
  });

  it('requires a dated entry at each end in order, even when the current stage is known', () => {
    const history = buyerHistory([{ ...hala, buyerStage: null }, { ...hala, id: 'snapshot', buyerStage: 'DEAL' }], [
      stage(1, 'QUALIFIED', 'STARTED'), stage(2, 'STARTED'), stage(2, 'QUALIFIED'),
      { ...stage(3, 'DEAL'), occurredAt: null }, stage(11, 'QUALIFIED'),
    ], new Map(), now);
    expect(history.steps[0]).toMatchObject({ reached: 1, advanced: 0, rate: 0 });
    expect(history.steps[2]).toMatchObject({ reached: 0, advanced: 0, rate: null });
    expect(history.total).toMatchObject({ reached: 1, advanced: 0, rate: 0 });
    expect(history.coverage).toMatchObject({ buyers: 2, transitions: 3, undatedBuyers: 1, unknown: 2, excluded: 1 });
    expect(history.buyers[0].observations[3]).toMatchObject({ status: 'DEAL', occurredAt: null, provenance: 'unknown' });
    expect(history.buyers[1].observations).toMatchObject([
      { evidenceId: 'snapshot:snapshot', status: 'DEAL', occurredAt: null, provenance: 'unknown' },
    ]);
  });

  it('counts decided calls once and distinguishes no decision from zero bookings', () => {
    const calls = [call('a', 'NO_ANSWER', day(3)), call('b', 'BOOKED', null), call('c', 'BOOKED', day(11))];
    const none = buyerHistory([hala], calls, new Map(), now);
    expect(none.close).toMatchObject({ decided: 0, rate: null });
    expect(none.coverage).toMatchObject({ unknown: 2, excluded: 2, start: day(3) });
    const declined = call('d', 'NOT_INTERESTED', day(10));
    const lost = buyerHistory([hala], [...calls, declined, declined, { ...declined, evidenceId: 'other' }], new Map(), now);
    expect(lost.close).toMatchObject({ lost: 1, won: 0, decided: 1, rate: 0 });
    expect(buyerHistory([hala], [declined, call('e', 'BOOKED', day(9))], new Map(), now).close.rate).toBe(0.5);
  });

  it('includes a dated call with an unknown outcome in coverage and excludes unrelated calls', () => {
    const history = buyerHistory([hala, { ...hala, id: 'seller', buyerStage: null }], [
      { ...call('a', 'UNKNOWN', day(3)), provenance: 'unknown' },
      { ...call('b', 'BOOKED', day(1)), buyerId: 'seller' },
    ], new Map(), now);
    expect(history.coverage).toMatchObject({ buyers: 1, unknown: 2, excluded: 1, start: day(3), undatedBuyers: 0 });
    expect(history.close).toMatchObject({ decided: 0, rate: null });
  });

  it('keeps a future booking separate from attendance and preserves distinct evidence from one record', () => {
    const booking: BuyerObservation = {
      buyerId: hala.id, kind: 'booking', entity: 'viewing', entityId: 'land', evidenceId: 'visit',
      occurredAt: day(4), scheduledAt: day(14), status: 'BOOKED', provenance: 'derived',
    };
    const payment: BuyerObservation = {
      buyerId: hala.id, kind: 'obligation', entity: 'dealPayment', entityId: 'commission', evidenceId: 'bill',
      occurredAt: day(2), status: 'COMMISSION', amountMicros: 40_000_000_000, currency: 'EGP', provenance: 'recorded',
    };
    const due: BuyerObservation = { ...payment, kind: 'due', occurredAt: day(3) };
    const history = buyerHistory([{ ...hala, buyerStage: null }], [
      booking, { ...booking, kind: 'attendance', status: 'DONE' }, due, payment, due,
    ], new Map(), now);
    expect(history.buyers[0].observations).toEqual([payment, due, booking]);
    expect(history.coverage).toMatchObject({ buyers: 1, excluded: 1, transitions: 0 });
    expect(history.total?.rate).toBeNull();
  });

  it('honours a restored person over an older merge and never infers their current stage date', () => {
    const restored = { ...hala, id: 'restored' };
    const history = buyerHistory([restored, hala], [stage(2, 'LOST', 'STARTED', restored.id)], new Map([[restored.id, hala.id]]), now);
    expect(history.coverage).toMatchObject({ buyers: 2, transitions: 1, undatedBuyers: 1, unknown: 2 });
    expect(history.buyers[1].observations).toMatchObject([
      { status: 'LOST', occurredAt: day(2) }, { status: 'QUALIFIED', occurredAt: null, evidenceId: 'snapshot:restored' },
    ]);
    expect(history.steps[1].rate).toBeNull();
  });

  it('counts actual exposure separately from assignment and never dates it from a nearby call', () => {
    const source = call('first', 'BOOKED', day(3));
    const assignment: BuyerObservation = { ...source, kind: 'assignment', evidenceId: 'trial', status: 'ASSIGNED' };
    const exposure: BuyerObservation = { ...assignment, kind: 'exposure', status: 'SHOWN', occurredAt: null };
    const assigned = buyerHistory([hala], [source, assignment], new Map(), now);
    expect(assigned.buyers[0].observations.some((row) => row.kind === 'exposure')).toBe(false);
    const replay = buyerHistory([hala], [source, assignment, exposure, exposure], new Map(), now);
    expect(replay.buyers[0].observations.filter((row) => row.kind === 'exposure')).toEqual([
      { ...exposure, provenance: 'unknown' },
    ]);
    expect(replay.close).toEqual(assigned.close);
  });

  it('excludes missing, deleted and cyclic identities without exposing their observations', () => {
    const history = buyerHistory([{ ...hala, deletedAt: day(2) }], [
      stage(1, 'STARTED'), stage(2, 'QUALIFIED', null, 'missing'), stage(3, 'LOST', null, 'a'),
    ], new Map([['a', 'b'], ['b', 'a']]), now);
    expect(history.buyers).toEqual([]);
    expect(history.coverage).toMatchObject({ start: null, buyers: 0, transitions: 0, excluded: 3 });
  });
});
