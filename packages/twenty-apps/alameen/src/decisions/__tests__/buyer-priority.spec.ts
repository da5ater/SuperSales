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
const fact = (buyerId: string, status: string, when = tomorrow): ViewingFact => ({ buyerId, status, statusChanged: true, at: when.toISOString(), startsAt: when.toISOString(), viewingId: buyerId + '-' + status });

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

  it.each(['CANCELLED', 'NO_SHOW'])('does not renew an old or undated %s when the buyer changes', (status) => {
    const previous = fact('weak', status, new Date('2026-10-02T12:00:00Z'));
    const moved = { ...previous, at, buyerId: 'strong', statusChanged: false };
    for (const facts of [[previous, moved], [moved]]) {
      const strong = rankBuyers({ ...inputs(), facts }, now).find((person) => person.id === 'strong');
      expect(strong?.selected).toBe(true);
    }
    expect(rankBuyers({ ...inputs(), facts: [fact('strong', status, now)] }, now)[1].selected).toBe(false);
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
      fact('strong', 'DONE', end), fact('strong', 'DONE', end), { ...fact('strong', 'DONE'), viewingId: 'other' }, fact('both', 'DONE', new Date(end.getTime() + 1)));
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

  it('follows the retained merge events after both intermediate records have been purged', () => {
    const data = inputs();
    const snapshot = { id: 's', by: 'عينة', at, buyers: rankBuyers(data, now) };
    data.people = data.people.filter((p) => p.id === 'strong' || p.id === 'both');
    data.merges = new Map([['weak', 'none'], ['none', 'strong']]);
    data.facts.push(fact('weak', 'DONE'));
    expect(rankBuyers(data, now)[0]).toMatchObject({ id: 'strong', manual: true, selected: true });
    expect(compareBuyers(snapshot, data, end)).toMatchObject({
      eligible: 2, overlap: 2, manual: { observed: 2, held: 1 }, evidence: { observed: 2, held: 1 },
    });
  });

  it('keeps a live duplicate distinct when a merge event exists but the guarded merge did not finish', () => {
    const data = inputs();
    data.merges = new Map([['weak', 'strong']]);
    const buyers = rankBuyers(data, now);
    expect(buyers).toHaveLength(4);
    expect(buyers[0]).toMatchObject({ id: 'weak', manual: true });
    expect(buyers[1]).toMatchObject({ id: 'strong', manual: false });
  });

  const outcome = (...facts: ViewingFact[]) => {
    const data = inputs();
    const snapshot = { id: 's', by: 'عينة', at, buyers: rankBuyers(data, now) };
    return compareBuyers(snapshot, { ...data, facts }, new Date(end.getTime() + 1));
  };

  it('excludes a visit before ranking recorded as DONE later', () => {
    const past = { ...fact('weak', 'DONE'), startsAt: '2026-11-30T18:00:00Z' };
    expect(outcome(past).rows[0].held).toBe(false);
  });

  it('excludes a future scheduled viewing marked DONE early even within the 30 days', () => {
    const early = { ...fact('weak', 'DONE'), startsAt: '2026-12-15T18:00:00Z' };
    expect(outcome(early).rows[0].held).toBe(false);
    expect(rankBuyers({ ...inputs(), facts: [early] }, end)[0].selected).toBe(false);
  });

  const premature = { ...fact('weak', 'DONE'), startsAt: '2026-12-15T18:00:00Z' };
  const reassigned = { ...premature, at: end.toISOString(), buyerId: 'none', statusChanged: false };

  it('does not validate premature DONE on reassignment after the visit time, even out of order', () => {
    const report = outcome(reassigned, premature);
    expect(report.rows[2]).toMatchObject({ held: false, viewings: [{ statusAt: premature.at, at: reassigned.at }] });
    expect(rankBuyers({ ...inputs(), facts: [reassigned, premature] }, end)[2].selected).toBe(false);
  });

  it('does not validate premature DONE on an automatic person merge', () => {
    const data = inputs();
    const snapshot = { id: 's', by: 'عينة', at, buyers: rankBuyers(data, now) };
    data.people[0].mergedIntoId = 'none';
    data.facts = [premature, reassigned];
    expect(compareBuyers(snapshot, data, end).manual).toMatchObject({ observed: 2, held: 0 });
    expect(rankBuyers(data, end).find((p) => p.id === 'none')?.selected).toBe(false);
  });

  it('keeps missing status proof unknown on a buyer-only edit without prior facts', () => {
    expect(outcome(reassigned).rows[2]).toMatchObject({ held: null, viewings: [{ statusAt: null }] });
  });

  it('keeps the original DONE time on a date-only edit', () => {
    const edited = { ...premature, startsAt: '2026-12-16T18:00:00Z', at: end.toISOString(), statusChanged: false };
    expect(outcome(premature, edited).rows[0]).toMatchObject({ held: false, viewings: [{ statusAt: premature.at }] });
  });

  it('uses a new confirmation after a real status change ends the premature DONE run', () => {
    const cancelled = { ...premature, at: '2026-12-10T12:00:00Z', status: 'CANCELLED' };
    const confirmed = { ...premature, at: end.toISOString() };
    expect(outcome(confirmed, cancelled, premature).rows[0]).toMatchObject({ held: true, viewings: [{ statusAt: confirmed.at }] });
  });

  it('uses the last status through the observation horizon when DONE was corrected to NO_SHOW', () => {
    const done = fact('weak', 'DONE');
    const corrected = { ...done, at: end.toISOString(), status: 'NO_SHOW' };
    const later = { ...done, at: new Date(end.getTime() + 1).toISOString() };
    expect(outcome(corrected, done, later).rows[0]).toMatchObject({ held: false, viewings: [{ label: 'ماجاش' }] });
    expect(outcome(done, { ...later, status: 'NO_SHOW' }).rows[0].held).toBe(true);
    expect(rankBuyers({ ...inputs(), facts: [corrected, done, later] }, end)[0].selected).toBe(false);
  });

  it('leaves a DONE viewing with no visit date unknown and out of the denominator', () => {
    const missing = { ...fact('weak', 'DONE'), startsAt: null };
    expect(outcome(missing).manual).toEqual({ total: 2, observed: 1, held: 0, unknown: 1 });
    expect(rankBuyers({ ...inputs(), facts: [missing] }, end)[0].selected).toBe(false);
  });

  it('never lets a date known after ranking change the frozen evidence selection', () => {
    const missing = { ...fact('weak', 'DONE', now), startsAt: null };
    const later = { ...fact('weak', 'DONE'), statusChanged: false };
    const data = { ...inputs(), facts: [missing, later] };
    const snapshot = { id: 's', by: 'عينة', at, buyers: rankBuyers(data, now) };
    expect(rankBuyers(data, tomorrow)[0].selected).toBe(false);
    expect(compareBuyers(snapshot, data, end).rows[0]).toMatchObject({ selected: false, held: false });
  });

  it('stores visit and recording time separately and gives a date correction its own identity', () => {
    const before: ViewingRecord = { createdAt: at, updatedAt: at, buyerId: 'strong', startsAt: at, status: 'BOOKED' };
    const after = { ...before, updatedAt: tomorrow.toISOString(), status: 'DONE' };
    const change = { recordId: 'visit', properties: { before, after } };
    const [row] = viewingStatus(change);
    expect(row).toMatchObject({ occurredAt: tomorrow.toISOString(), subjectId: 'strong', payload: { status: 'DONE', viewingId: 'visit', startsAt: at } });
    expect(viewingStatus(change)[0].id).toBe(row.id);
    expect(viewingStatus({ ...change, properties: { before: after, after: { ...after, updatedAt: end.toISOString() } } })).toEqual([]);
    expect(viewingStatus({ ...change, recordId: 'other' })[0].id).not.toBe(row.id);
    const [corrected] = viewingStatus({ ...change, properties: { before: after, after: { ...after, startsAt: null } } });
    expect(corrected.id).not.toBe(row.id);
    expect(corrected.payload).toMatchObject({ startsAt: null, statusChanged: false });
  });
});
