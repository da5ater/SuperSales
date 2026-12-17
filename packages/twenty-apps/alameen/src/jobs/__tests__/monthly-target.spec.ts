import { describe, expect, it } from 'vitest';

import { cairoDay, cairoMonth, cairoMonthKey, HISTORY_MONTHS, historyStart, monthByMonth, monthlyTarget, monthlyTargetReport, targetPlan, type TargetInput } from 'src/jobs/monthly-target';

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
    payments: [
      { paidAt: '2026-11-30T21:59:59Z', amount: 1_000 },
      { paidAt: '2026-12-02T10:00:00Z', amount: 50_000 },
      { paidAt: '2026-12-31T21:59:59Z', amount: 25_000 },
      { paidAt: '2026-12-31T22:00:00Z', amount: 9_000 },
      { paidAt: null, amount: 7_000 },
    ],
    outcomes: { BOOKED: 8, NOT_INTERESTED: 12, NO_ANSWER: 30 },
    monthOutcomes: { BOOKED: 2, NOT_INTERESTED: 3, CALL_BACK: 4 },
    todayOutcomes: { BOOKED: 1, NOT_INTERESTED: 1, CALL_BACK: 2 },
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

  // The plan as it stood this morning (today's BOOKED and NOT_INTERESTED call taken off the all-time counts): 7
  // deals (310k at 50k each), 7 bookings over 5 deals = 1.4 a deal -> 10 bookings, close 7 of 18 -> 26 decided
  // calls. Day 16 of 31 leaves 16 days, today included.
  it('spreads what was left of the plan this morning over the days left, today included', () => {
    expect(monthlyTargetReport(input).quota).toEqual({
      daysLeft: 16,
      gap: 235_000,
      behind: 85_000,
      // 10 needed, 1 booked before today: 9 over 16 days
      booked: { needed: 1, done: 1 },
      // 26 needed, 3 decided before today: 23 over 16 days
      decided: { needed: 2, done: 2 },
    });
  });

  it('keeps today\'s number put as today\'s calls come in', () => {
    const later = (extra: number) =>
      monthlyTargetReport({
        ...input,
        outcomes: { ...input.outcomes, BOOKED: 8 + extra, NOT_INTERESTED: 12 + extra },
        monthOutcomes: { BOOKED: 2 + extra, NOT_INTERESTED: 3 + extra },
        todayOutcomes: { BOOKED: 1 + extra, NOT_INTERESTED: 1 + extra },
      }).quota;
    expect(later(0)).toMatchObject({ booked: { needed: 1, done: 1 }, decided: { needed: 2, done: 2 } });
    expect(later(6)).toMatchObject({ booked: { needed: 1, done: 7 }, decided: { needed: 2, done: 14 } });
  });

  it('asks for the whole rest on the last day, and nothing once the month\'s plan is met', () => {
    const last = monthlyTargetReport({ ...input, month: cairoMonth(new Date('2026-12-31T10:00:00Z')), todayOutcomes: {} });
    expect(last.quota).toMatchObject({ daysLeft: 1, booked: { needed: 10, done: 0 }, decided: { needed: 25, done: 0 } });
    const met = monthlyTargetReport({ ...input, payments: [{ paidAt: '2026-12-02T10:00:00Z', amount: 400_000 }], monthOutcomes: { BOOKED: 20, NOT_INTERESTED: 30 }, todayOutcomes: {} });
    expect(met.quota).toMatchObject({ gap: 0, booked: { needed: 0 }, decided: { needed: 0 } });
    expect(met.quota.behind).toBeLessThan(0);
  });

  it('has no quota without a target, but still counts today', () => {
    expect(monthlyTargetReport({ ...input, target: null }).quota).toEqual({ daysLeft: 16, gap: null, behind: null, booked: { needed: null, done: 1 }, decided: { needed: null, done: 2 } });
  });
});

describe('cairoDay', () => {
  it('runs from midnight to midnight Cairo time', () => {
    expect(cairoDay(new Date('2026-12-16T10:00:00Z'))).toEqual({ start: '2026-12-15T22:00:00.000Z', end: '2026-12-16T22:00:00.000Z' });
    // 23:30 UTC is already the 17th in Cairo
    expect(cairoDay(new Date('2026-12-16T23:30:00Z')).start).toBe('2026-12-16T22:00:00.000Z');
    // the last day of a month ends at the next month's start
    expect(cairoDay(new Date('2026-12-31T10:00:00Z')).end).toBe('2026-12-31T22:00:00.000Z');
  });

  it('starts the spring-forward day at its own midnight', () => {
    // Egypt moves to UTC+3 at midnight on the last Friday of April: Friday 2026-04-24 starts at 22:00Z Thursday,
    // still on winter time, and ends at 21:00Z Friday.
    expect(cairoDay(new Date('2026-04-24T10:00:00Z'))).toEqual({ start: '2026-04-23T22:00:00.000Z', end: '2026-04-24T21:00:00.000Z' });
  });
});

describe('monthByMonth', () => {
  const month = cairoMonth(new Date('2026-12-16T10:00:00Z'));

  it('puts each deal and payment in its Cairo month, newest first', () => {
    const rows = monthByMonth(month, {
      deals: [
        { agreedAt: '2026-10-31T22:30:00Z', expected: 40_000 },
        { agreedAt: '2026-12-05T10:00:00Z', expected: 60_000 },
        { agreedAt: '2026-12-06T10:00:00Z', expected: 20_000 },
      ],
      payments: [
        { paidAt: '2026-11-15T10:00:00Z', amount: 20_000 },
        { paidAt: '2026-11-30T22:00:00Z', amount: 5_000 },
      ],
    });
    expect(rows).toEqual([
      { month: '2026-12', deals: 2, expected: 80_000, collected: 5_000 },
      { month: '2026-11', deals: 1, expected: 40_000, collected: 20_000 },
    ]);
  });

  it('keeps an empty month between two busy ones, and drops the empty months before the first', () => {
    const rows = monthByMonth(month, { deals: [{ agreedAt: '2026-09-10T10:00:00Z', expected: 10_000 }], payments: [{ paidAt: '2026-12-01T10:00:00Z', amount: 3_000 }] });
    expect(rows.map((row) => row.month)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09']);
    expect(rows[1]).toEqual({ month: '2026-11', deals: 0, expected: 0, collected: 0 });
  });

  it('always shows this month, even with nothing in it', () => {
    expect(monthByMonth(month, { deals: [], payments: [] })).toEqual([{ month: '2026-12', deals: 0, expected: 0, collected: 0 }]);
  });

  it('goes back at most a year, across the new year', () => {
    const january = cairoMonth(new Date('2027-01-10T10:00:00Z'));
    const rows = monthByMonth(january, {
      deals: [
        { agreedAt: '2026-02-10T10:00:00Z', expected: 1 },
        { agreedAt: '2026-01-10T10:00:00Z', expected: 1 },
      ],
      payments: [],
    });
    expect(rows).toHaveLength(HISTORY_MONTHS);
    expect(rows[1].month).toBe('2026-12');
    expect(rows[rows.length - 1]).toEqual({ month: '2026-02', deals: 1, expected: 1, collected: 0 });
  });

  it('skips a deal or payment with no date', () => {
    expect(monthByMonth(month, { deals: [{ agreedAt: null, expected: 9 }], payments: [{ paidAt: 'not a date', amount: 9 }] })).toEqual([
      { month: '2026-12', deals: 0, expected: 0, collected: 0 },
    ]);
    expect(cairoMonthKey(null)).toBeNull();
  });

  it('reads payments from midnight Cairo time on the 1st of the oldest month shown', () => {
    expect(historyStart(month)).toBe('2025-12-31T22:00:00.000Z');
  });
});
