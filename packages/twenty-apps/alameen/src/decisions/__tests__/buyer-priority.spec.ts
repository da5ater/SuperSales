import { describe, expect, it } from 'vitest';

import { viewingStatus, type ViewingRecord } from 'src/command-center/crm/events';
import {
  compareBuyers, type PriorityInputs, type PriorityPerson, rankBuyers, type ViewingFact,
} from 'src/decisions/buyer-priority';

const at = '2026-12-01T21:59:59.999Z';
const now = new Date(at);
const tomorrow = new Date('2026-12-01T22:00:00Z');
const end = new Date('2026-12-31T21:59:59.999Z');
const buyer = (id: string): PriorityPerson => ({
  id, name: { firstName: id, lastName: null }, temperature: 'WARM', buyerStage: 'STARTED', deletedAt: null, mergedIntoId: null,
});
const inputs = (): PriorityInputs => ({
  people: ['weak', 'strong', 'none', 'both'].map(buyer),
  marks: ['weak', 'both'].map((buyerId) => ({ buyerId, at, by: 'عينة', hot: true, reason: 'مراجعة' })),
  calls: ['strong', 'both'].map((personId) => ({ id: 'call-' + personId, personId, calledAt: at, updatedAt: at, outcome: 'INTERESTED' })),
  facts: [],
});
const fact = (buyerId: string, status: string, when = tomorrow): ViewingFact => ({ buyerId, status, at: when.toISOString(), viewingId: buyerId + '-' + status });

describe('daily priority', () => {
  it('keeps the choice attributable after Cairo midnight without changing temperature', () => {
    const data = inputs();
    expect(rankBuyers(data, now)).toMatchObject([
      { manual: true, selected: false, temperature: 'WARM', signals: [] },
      { manual: false, selected: true, signals: [{ kind: 'call', id: 'call-strong', at }] },
      { manual: false, selected: false, signals: [] },
      { manual: true, selected: true },
    ]);
    expect(rankBuyers(data, tomorrow)[0]).toMatchObject({
      manual: false, temperature: 'WARM', history: [{ at, hot: true, by: 'عينة', reason: 'مراجعة' }],
    });
    data.marks[0].at = '2026-07-01T20:59:59.999Z';
    expect(rankBuyers(data, new Date('2026-07-01T21:00:00Z'))[0].manual).toBe(false);
  });

  it('uses the last decision, omits future evidence and explains contradictory signals', () => {
    const data = inputs();
    data.marks.unshift({ ...data.marks[0], hot: false, at: tomorrow.toISOString() });
    data.calls.push({ ...data.calls[0], id: 'future', personId: 'none', calledAt: tomorrow.toISOString() });
    data.calls.push({ ...data.calls[0], id: 'later-edit', personId: 'none', updatedAt: tomorrow.toISOString() });
    data.facts.push(fact('weak', 'DONE'), fact('strong', 'NO_SHOW', now));
    const [weak, strong, none] = rankBuyers(data, now);
    expect(weak).toMatchObject({ selected: false, manual: true });
    expect(strong.selected).toBe(false);
    expect(strong.reason).toContain('متعارضة');
    expect(strong.signals.map((s) => s.kind).sort()).toEqual(['call', 'viewing']);
    expect(none.signals).toEqual([]);
    expect(rankBuyers(data, tomorrow)[0]).toMatchObject({ selected: true, manual: false });
  });
});

describe('attendance on one frozen population', () => {
  it('waits for full observation, includes the last millisecond, excludes the rank instant and counts distinct buyers', () => {
    const data = inputs();
    const snapshot = { id: 's', by: 'عينة', at, buyers: rankBuyers(data, now) };
    data.facts.push(fact('weak', 'DONE', now), fact('weak', 'BOOKED'), fact('weak', 'CANCELLED'), fact('both', 'NO_SHOW'),
      fact('strong', 'DONE', end), fact('strong', 'DONE', end), fact('strong', 'DONE'), fact('both', 'DONE', new Date(end.getTime() + 1)));
    data.calls = [];
    data.people.push(buyer('late'));
    const incomplete = compareBuyers(snapshot, data, new Date(end.getTime() - 1));
    expect(incomplete.evidence).toEqual({ total: 2, observed: 0, held: 0, unknown: 2 });
    const full = compareBuyers(snapshot, data, end);
    expect(full).toMatchObject({
      eligible: 4, overlap: 1, until: end.toISOString(),
      manual: { total: 2, observed: 2, held: 0, unknown: 0 },
      evidence: { total: 2, observed: 2, held: 1, unknown: 0 },
    });
    expect(full.rows[1].signals[0].id).toBe('call-strong');
    expect(full.rows[1].viewings).toHaveLength(2);
    expect(full.rows[1].viewings.some((signal) => signal.at === end.toISOString())).toBe(true);
    data.people[1].deletedAt = new Date(end.getTime() + 1).toISOString();
    expect(compareBuyers(snapshot, data, new Date(end.getTime() + 1000))).toEqual(full);
  });

  it('follows merge chains and never counts a deleted buyer without complete follow-up as a miss', () => {
    const data = inputs();
    const snapshot = { id: 's', by: 'عينة', at, buyers: rankBuyers(data, now) };
    data.people[0].mergedIntoId = 'none';
    data.people[2].mergedIntoId = 'strong';
    data.people[3].deletedAt = tomorrow.toISOString();
    data.facts.push(fact('weak', 'DONE'), fact('strong', 'DONE'));
    expect(rankBuyers(data, now)).toMatchObject([{ id: 'strong', manual: true, selected: true }]);
    const result = compareBuyers(snapshot, data, end);
    expect(result).toMatchObject({ eligible: 2, overlap: 2, manual: { total: 2, observed: 1, held: 1, unknown: 1 } });
    expect(result.evidence).toEqual(result.manual);
  });

  it('dates attendance by a real status transition, never by a reschedule or a replay', () => {
    const before: ViewingRecord = { createdAt: at, updatedAt: at, buyerId: 'strong', status: 'BOOKED' };
    const after = { ...before, updatedAt: tomorrow.toISOString(), status: 'DONE' };
    const change = { recordId: 'visit', properties: { before, after } };
    const [row] = viewingStatus(change);
    expect(row).toMatchObject({ occurredAt: tomorrow.toISOString(), subjectId: 'strong', payload: { status: 'DONE', viewingId: 'visit' } });
    expect(viewingStatus(change)[0].id).toBe(row.id);
    expect(viewingStatus({ ...change, properties: { before: after, after: { ...after, updatedAt: end.toISOString() } } })).toEqual([]);
    expect(viewingStatus({ ...change, recordId: 'other' })[0].id).not.toBe(row.id);
  });
});
