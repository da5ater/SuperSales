import { describe, expect, it } from 'vitest';

import { callAssignee, freshnessStep, freshnessTaskId, isTaskSettled, type ListingStatus } from 'src/jobs/freshness';

const DAY = 86_400_000;
const confirmed = new Date('2026-11-01T09:00:00Z');
const day = (days: number, from = confirmed) => new Date(from.getTime() + days * DAY);
// The clock moved to `days` after the last confirmation; the listing was unconfirmed `unconfirmedOn` days after it.
const step = (status: ListingStatus, days: number, { unconfirmedOn = 30 as number | null, hasEscalationTask = false } = {}) =>
  freshnessStep(
    { status, lastConfirmedAt: confirmed, unconfirmedAt: unconfirmedOn === null ? null : day(unconfirmedOn), hasEscalationTask },
    day(days),
  );

describe('freshnessStep', () => {
  it('leaves an available listing alone until 30 days, then unconfirms it', () => {
    expect(step('AVAILABLE', 29)).toBe('none');
    expect(step('AVAILABLE', 29.99)).toBe('none');
    expect(step('AVAILABLE', 30)).toBe('unconfirm');
  });

  it('escalates an unconfirmed listing once, 7 days after it was unconfirmed', () => {
    expect(step('UNCONFIRMED', 30)).toBe('none');
    expect(step('UNCONFIRMED', 36.9)).toBe('none');
    expect(step('UNCONFIRMED', 37)).toBe('escalate');
    expect(step('UNCONFIRMED', 37, { hasEscalationTask: true })).toBe('none');
  });

  it('withdraws an unconfirmed listing 14 days after it was unconfirmed, escalation task or not', () => {
    expect(step('UNCONFIRMED', 43.9, { hasEscalationTask: true })).toBe('none');
    expect(step('UNCONFIRMED', 44)).toBe('withdraw');
    expect(step('UNCONFIRMED', 44, { hasEscalationTask: true })).toBe('withdraw');
  });

  it('gives a backlog listing its full two weeks: confirmed 60 days ago, unconfirmed today', () => {
    const today = day(60);
    const backlog = (status: ListingStatus, daysAfterToday: number, hasEscalationTask = false) =>
      freshnessStep(
        { status, lastConfirmedAt: confirmed, unconfirmedAt: status === 'AVAILABLE' ? null : today, hasEscalationTask },
        day(daysAfterToday, today),
      );

    expect(backlog('AVAILABLE', 0)).toBe('unconfirm');
    expect(backlog('UNCONFIRMED', 1)).toBe('none');
    expect(backlog('UNCONFIRMED', 6.9)).toBe('none');
    expect(backlog('UNCONFIRMED', 7)).toBe('escalate');
    expect(backlog('UNCONFIRMED', 8, true)).toBe('none');
    expect(backlog('UNCONFIRMED', 13.9, true)).toBe('none');
    expect(backlog('UNCONFIRMED', 14, true)).toBe('withdraw');
  });

  it('gives a listing a person set to unconfirmed its call task first, which starts the clock', () => {
    expect(step('UNCONFIRMED', 60, { unconfirmedOn: null })).toBe('unconfirm');
  });

  it('never moves a listing confirmed within 30 days, whatever its status', () => {
    expect(step('UNCONFIRMED', 10, { unconfirmedOn: -30 })).toBe('none');
  });

  it('never moves a reserved, sold or withdrawn listing', () => {
    for (const status of ['RESERVED', 'SOLD', 'WITHDRAWN'] as const) {
      for (const days of [29, 30, 37, 44, 400]) expect(step(status, days)).toBe('none');
    }
  });

  it('only unconfirms an available listing, even one far past 44 days', () => {
    expect(step('AVAILABLE', 37)).toBe('unconfirm');
    expect(step('AVAILABLE', 44)).toBe('unconfirm');
  });
});

describe('isTaskSettled', () => {
  const listing = { id: 'b0f7c5c2-4f0e-4b8a-9a43-111111111111', lastConfirmedAt: confirmed };
  const call = freshnessTaskId(listing, 'call');
  const escalation = freshnessTaskId(listing, 'escalation');

  it('keeps the tasks of the period the listing is still in', () => {
    expect(isTaskSettled(call, { ...listing, status: 'UNCONFIRMED' })).toBe(false);
    expect(isTaskSettled(escalation, { ...listing, status: 'UNCONFIRMED' })).toBe(false);
    expect(isTaskSettled(call, { ...listing, status: 'AVAILABLE' })).toBe(false);
  });

  it('settles both tasks once the listing is confirmed again', () => {
    const confirmedAgain = { ...listing, lastConfirmedAt: day(40), status: 'AVAILABLE' as const };
    expect(isTaskSettled(call, confirmedAgain)).toBe(true);
    expect(isTaskSettled(escalation, confirmedAgain)).toBe(true);
  });

  it('settles both tasks once the listing is withdrawn', () => {
    expect(isTaskSettled(call, { ...listing, status: 'WITHDRAWN' })).toBe(true);
    expect(isTaskSettled(escalation, { ...listing, status: 'WITHDRAWN' })).toBe(true);
  });
});

describe('callAssignee', () => {
  const tim = { id: 'tim', userEmail: 'tim@apple.dev' };
  const jony = { id: 'jony', userEmail: 'jony.ive@apple.dev' };

  it('picks the member whose login is the set email, in any case', () => {
    expect(callAssignee([tim, jony], 'Tim@Apple.dev ')).toBe('tim');
  });

  it('assigns nobody when the set email matches no member', () => {
    expect(callAssignee([tim, jony], 'nobody@apple.dev')).toBeNull();
    expect(callAssignee([tim], 'nobody@apple.dev')).toBeNull();
  });

  it('with no email set, picks the only member, and nobody among several', () => {
    expect(callAssignee([tim], undefined)).toBe('tim');
    expect(callAssignee([tim], '')).toBe('tim');
    expect(callAssignee([tim, jony], undefined)).toBeNull();
    expect(callAssignee([], undefined)).toBeNull();
  });
});
