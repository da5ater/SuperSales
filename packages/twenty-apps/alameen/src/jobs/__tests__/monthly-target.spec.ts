import { describe, expect, it } from 'vitest';

import { cairoMonth, monthlyTarget, monthlyTargetReport, targetPlan, type TargetInput } from 'src/jobs/monthly-target';

describe('monthlyTarget', () => {
  it('reads the setting as EGP, with commas, spaces and Arabic digits', () => {
    for (const raw of ['200000', ' 200,000 ', '٢٠٠٠٠٠', '٢٠٠٬٠٠٠']) expect(monthlyTarget(raw)).toEqual({ target: 200_000, invalid: false });
    expect(monthlyTarget('1500.5').target).toBe(1500.5);
    expect(monthlyTarget('١٥٠٠٫٥').target).toBe(1500.5);
  });

  it('has no target and nothing wrong when the setting is empty', () => {
    for (const raw of [undefined, '', '   ']) expect(monthlyTarget(raw)).toEqual({ target: null, invalid: false });
  });

  it('flags a setting that is not a plain amount instead of reading it some other way', () => {
    for (const raw of ['0', '-5', 'مية ألف', '200k', '1e5', '0x10', '1e12', 'NaN', '20000000000']) {
      expect(monthlyTarget(raw), raw).toEqual({ target: null, invalid: true });
    }
  });
});

describe('cairoMonth', () => {
  it('starts the month at midnight Cairo time, two hours before UTC in winter', () => {
    expect(cairoMonth(new Date('2026-12-16T10:00:00Z'))).toEqual({
      key: '2026-12',
      start: '2026-11-30T22:00:00.000Z',
      end: '2026-12-31T22:00:00.000Z',
      day: 16,
      days: 31,
    });
  });

  it('puts the last hours of the 31st UTC into the next Cairo month', () => {
    expect(cairoMonth(new Date('2026-12-31T23:30:00Z'))).toMatchObject({ key: '2027-01', day: 1, days: 31, start: '2026-12-31T22:00:00.000Z' });
  });

  it('uses the summer offset for a month that starts in summer time', () => {
    // Egypt keeps summer time (UTC+3) from the last Friday of April to the last Thursday of October.
    expect(cairoMonth(new Date('2026-07-10T12:00:00Z'))).toMatchObject({ key: '2026-07', start: '2026-06-30T21:00:00.000Z', end: '2026-07-31T21:00:00.000Z', days: 31 });
  });

  it('counts February right', () => {
    expect(cairoMonth(new Date('2028-02-10T12:00:00Z')).days).toBe(29);
    expect(cairoMonth(new Date('2027-02-10T12:00:00Z')).days).toBe(28);
  });
});

describe('targetPlan', () => {
  const deals = [
    { agreedAt: '2026-10-01T10:00:00Z', expected: 40_000 },
    { agreedAt: '2026-11-01T10:00:00Z', expected: 60_000 },
  ];

  it('works the target back to deals, booked calls and decided calls', () => {
    const plan = targetPlan(200_000, { deals, allDealCount: 2, outcomes: { BOOKED: 6, NOT_INTERESTED: 9 } });
    expect(plan).toEqual({ averageCommission: 50_000, dealsNeeded: 4, bookingsPerDeal: 3, bookedNeeded: 12, closeRate: 0.4, decidedNeeded: 30 });
  });

  it('rounds every count up: half a deal is still a deal to find', () => {
    const plan = targetPlan(110_000, { deals, allDealCount: 2, outcomes: { BOOKED: 3, NOT_INTERESTED: 4 } });
    expect(plan).toMatchObject({ dealsNeeded: 3, bookingsPerDeal: 1.5, bookedNeeded: 5, decidedNeeded: 12 });
  });

  it('stops where the history it divides by is empty', () => {
    expect(targetPlan(200_000, { deals: [], allDealCount: 0, outcomes: { BOOKED: 4 } })).toMatchObject({ averageCommission: null, dealsNeeded: null, bookedNeeded: null, decidedNeeded: null });
    expect(targetPlan(200_000, { deals, allDealCount: 2, outcomes: {} })).toMatchObject({ dealsNeeded: 4, bookingsPerDeal: null, bookedNeeded: null, closeRate: null, decidedNeeded: null });
    expect(targetPlan(200_000, { deals: [{ agreedAt: '2026-10-01T10:00:00Z', expected: 0 }], allDealCount: 1, outcomes: {} }).dealsNeeded).toBeNull();
  });

  it('spreads bookings over every deal made, fell-through ones too', () => {
    expect(targetPlan(200_000, { deals, allDealCount: 3, outcomes: { BOOKED: 6, NOT_INTERESTED: 9 } })).toMatchObject({ bookingsPerDeal: 2, bookedNeeded: 8, decidedNeeded: 20 });
  });

  it('still shows the averages without a target', () => {
    expect(targetPlan(null, { deals, allDealCount: 2, outcomes: { BOOKED: 6, NOT_INTERESTED: 9 } })).toEqual({
      averageCommission: 50_000,
      dealsNeeded: null,
      bookingsPerDeal: 3,
      bookedNeeded: null,
      closeRate: 0.4,
      decidedNeeded: null,
    });
  });
});

describe('monthlyTargetReport', () => {
  const month = cairoMonth(new Date('2026-12-16T10:00:00Z'));
  const input: TargetInput = {
    target: 310_000,
    targetInvalid: false,
    month,
    deals: [
      { agreedAt: '2026-11-30T21:59:59Z', expected: 50_000 },
      { agreedAt: '2026-11-30T22:00:00Z', expected: 30_000 },
      { agreedAt: '2026-12-31T21:59:59Z', expected: 20_000 },
      { agreedAt: '2026-12-31T22:00:00Z', expected: 100_000 },
    ],
    allDealCount: 5,
    monthCollected: 75_000,
    outcomes: { BOOKED: 8, NOT_INTERESTED: 12, NO_ANSWER: 30 },
    monthOutcomes: { BOOKED: 2, NOT_INTERESTED: 3, CALL_BACK: 4 },
  };

  it('counts only deals agreed inside the Cairo month', () => {
    expect(monthlyTargetReport(input)).toMatchObject({ month: '2026-12', deals: 2, agreedExpected: 50_000 });
  });

  it('sets this month against the pace a target of this size needs by today', () => {
    expect(monthlyTargetReport(input)).toMatchObject({ day: 16, days: 31, target: 310_000, pace: 160_000, collected: 75_000, booked: 2, decided: 5 });
  });

  it('has no pace without a target but keeps the actuals', () => {
    expect(monthlyTargetReport({ ...input, target: null, targetInvalid: true })).toMatchObject({ target: null, targetInvalid: true, pace: null, collected: 75_000, deals: 2, plan: { dealsNeeded: null } });
  });
});
