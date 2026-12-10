import { describe, expect, it } from 'vitest';

import { type DecisionItem } from 'src/command-center/contract';
import { byRank, moneyWeight, score, urgency } from 'src/decisions/rank';

const NOW = new Date('2026-12-10T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const item = (over: Partial<DecisionItem> = {}): DecisionItem => ({
  recordId: 'r',
  version: 'v',
  line: 'x',
  detail: null,
  money: { amount: null, currency: null },
  dueAt: null,
  open: { subject: 'person', id: 'r' },
  ...over,
});

describe('moneyWeight', () => {
  it('is 1 when the amount is unknown or in another currency', () => {
    expect(moneyWeight({ amount: null, currency: null })).toBe(1);
    expect(moneyWeight({ amount: null, currency: 'EGP' })).toBe(1);
    expect(moneyWeight({ amount: 5_000_000, currency: 'USD' })).toBe(1);
  });

  it('counts a null currency as EGP and grows with the logarithm of the amount', () => {
    expect(moneyWeight({ amount: 1_000_000, currency: null })).toBeCloseTo(2.04, 2);
    expect(moneyWeight({ amount: 1_000_000, currency: 'EGP' })).toBeCloseTo(2.04, 2);
    expect(moneyWeight({ amount: 5_000_000, currency: 'EGP' })).toBeCloseTo(2.71, 2);
    expect(moneyWeight({ amount: 0, currency: 'EGP' })).toBe(1);
  });
});

describe('urgency', () => {
  it('is the type\'s base urgency with no due date or before it', () => {
    expect(urgency({ dueAt: null }, { urgency: 2 }, NOW)).toBe(2);
    expect(urgency({ dueAt: daysAgo(-3) }, { urgency: 2 }, NOW)).toBe(2);
  });

  it('grows by a seventh of the base per day overdue, up to 14 days', () => {
    expect(urgency({ dueAt: daysAgo(7) }, { urgency: 2 }, NOW)).toBeCloseTo(4);
    expect(urgency({ dueAt: daysAgo(14) }, { urgency: 2 }, NOW)).toBeCloseTo(6);
    expect(urgency({ dueAt: daysAgo(60) }, { urgency: 2 }, NOW)).toBeCloseTo(6);
  });
});

describe('score and order', () => {
  it('multiplies money by urgency', () => {
    const big = item({ money: { amount: 1_000_000, currency: 'EGP' }, dueAt: daysAgo(7) });
    expect(score(big, { urgency: 2 }, NOW)).toBeCloseTo(moneyWeight(big.money) * 4);
  });

  it('sorts by score, then the earlier due date with none last, then the key', () => {
    const rows = [
      { key: 'd', score: 1, dueAt: null },
      { key: 'c', score: 1, dueAt: '2026-12-02T00:00:00Z' },
      { key: 'b', score: 1, dueAt: '2026-12-01T00:00:00Z' },
      { key: 'a', score: 1, dueAt: '2026-12-01T00:00:00Z' },
      { key: 'z', score: 3, dueAt: null },
    ];
    expect([...rows].sort(byRank).map((row) => row.key)).toEqual(['z', 'a', 'b', 'c', 'd']);
  });
});
