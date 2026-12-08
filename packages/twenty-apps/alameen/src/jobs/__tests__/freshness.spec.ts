import { describe, expect, it } from 'vitest';

import { freshnessStep, type ListingStatus } from 'src/jobs/freshness';

const confirmed = new Date('2026-11-01T09:00:00Z');
// The clock moved to `days` after the last confirmation.
const after = (days: number) => new Date(confirmed.getTime() + days * 86_400_000);
const step = (status: ListingStatus, days: number, hasEscalationTask = false) =>
  freshnessStep({ status, lastConfirmedAt: confirmed, hasEscalationTask }, after(days));

describe('freshnessStep', () => {
  it('leaves an available listing alone until 30 days, then unconfirms it', () => {
    expect(step('AVAILABLE', 29)).toBe('none');
    expect(step('AVAILABLE', 29.99)).toBe('none');
    expect(step('AVAILABLE', 30)).toBe('unconfirm');
  });

  it('escalates an unconfirmed listing once at 37 days', () => {
    expect(step('UNCONFIRMED', 30)).toBe('none');
    expect(step('UNCONFIRMED', 36.9)).toBe('none');
    expect(step('UNCONFIRMED', 37)).toBe('escalate');
    expect(step('UNCONFIRMED', 37, true)).toBe('none');
  });

  it('withdraws an unconfirmed listing at 44 days, escalation task or not', () => {
    expect(step('UNCONFIRMED', 43.9, true)).toBe('none');
    expect(step('UNCONFIRMED', 44)).toBe('withdraw');
    expect(step('UNCONFIRMED', 44, true)).toBe('withdraw');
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
