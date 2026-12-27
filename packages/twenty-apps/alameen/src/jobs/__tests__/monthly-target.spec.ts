import { describe, expect, it } from 'vitest';

import { buyerHistory, type BuyerObservation } from 'src/jobs/buyer-history';
import { datedReceipt } from 'src/jobs/commission';
import { cairoDay, cairoMonth, cairoMonthKey, HISTORY_MONTHS, historyStart, monthByMonth, monthlyTarget, monthlyTargetReport, type TargetInput } from 'src/jobs/monthly-target';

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
    payments: [
      { paidAt: '2026-11-30T21:59:59Z', amount: 1_000 },
      { paidAt: '2026-12-02T10:00:00Z', amount: 50_000 },
      { paidAt: '2026-12-31T21:59:59Z', amount: 25_000 },
      { paidAt: '2026-12-31T22:00:00Z', amount: 9_000 },
      { paidAt: null, amount: 7_000 },
    ],
    monthOutcomes: { BOOKED: 2, NOT_INTERESTED: 3, CALL_BACK: 4 },
    todayOutcomes: { BOOKED: 1, NOT_INTERESTED: 1, CALL_BACK: 2 },
  };

  it('counts only deals agreed inside the Cairo month', () => {
    expect(monthlyTargetReport(input)).toMatchObject({ month: '2026-12', deals: 2, agreedExpected: 50_000 });
  });

  it('limits uncertainty to the original receipt month and keeps deal goals independent', () => {
    const disputed = { id: 'edit', amount: 0, uncertain: true, paidAt: '2026-11-30T21:59:59Z' };
    const payments = [disputed, { amount: 400, paidAt: month.start }];
    const report = monthlyTargetReport({ ...input, deals: [], payments });
    expect(report.months).toMatchObject([{ collected: 400 }, { collected: 0, uncertain: true, disputedReceiptIds: ['edit'] }]);
    expect(report.worksheet.gap).toBe(309_600);
    const deals = monthlyTargetReport({ ...input, target: 3, mode: 'deals', payments: [{ ...disputed, paidAt: month.start }] });
    expect(deals).toMatchObject({ uncertain: true, worksheet: { gap: 3, actual: 0 } });
  });

  it('sets this month against the pace a target of this size needs by today', () => {
    expect(monthlyTargetReport(input)).toMatchObject({ day: 16, days: 31, target: 310_000, pace: 160_000, collected: 75_000, booked: 2, decided: 5 });
  });

  it('has no pace without a target but keeps the actuals', () => {
    expect(monthlyTargetReport({ ...input, target: null, targetInvalid: true })).toMatchObject({ target: null, targetInvalid: true, pace: null, collected: 75_000, deals: 2, worksheet: { deals: null, daily: null } });
  });

  it('keeps the daily quota independent of bookings and decisions and includes today', () => {
    const report = monthlyTargetReport(input);
    expect(report.quota).toEqual({ daysLeft: 16, gap: 235_000, behind: 85_000, booked: { done: 1 }, decided: { done: 2 } });
    const later = monthlyTargetReport({ ...input, todayOutcomes: { BOOKED: 7, NOT_INTERESTED: 7 } });
    expect(later.worksheet.daily).toBe(report.worksheet.daily);
    expect(later.quota).toMatchObject({ booked: { done: 7 }, decided: { done: 14 } });
  });

  it('asks for the whole rest on the last day and nothing after the target is met', () => {
    const last = monthlyTargetReport({ ...input, month: cairoMonth(new Date('2026-12-31T10:00:00Z')) });
    expect(last.quota.daysLeft).toBe(1);
    expect(last.worksheet.daily).toBe(1567);
    const met = monthlyTargetReport({ ...input, payments: [{ paidAt: '2026-12-02T10:00:00Z', amount: 400_000 }] });
    expect(met.worksheet).toMatchObject({ gap: 0, deals: 0, held: 0, conversations: 0, attempts: 0, daily: 0 });
    expect(met.quota.behind).toBeLessThan(0);
  });

  it('has no quota without a target, but still counts today', () => {
    expect(monthlyTargetReport({ ...input, target: null }).quota).toEqual({ daysLeft: 16, gap: null, behind: null, booked: { done: 1 }, decided: { done: 2 } });
  });
});

describe('monthly worksheet', () => {
  const now = new Date('2026-12-16T13:00:00Z');
  const month = cairoMonth(now);
  const plan = (raw: string, facts: Partial<TargetInput> = {}) => {
    const setting = monthlyTarget(raw);
    return monthlyTargetReport({
      ...setting, month, targetInvalid: setting.invalid, deals: [], payments: [], monthOutcomes: {}, todayOutcomes: {}, ...facts,
    }).worksheet;
  };

  it('works backward from cash or deals without rounding intermediate steps', () => {
    for (const raw of ['60000', 'deals:٢']) {
      const sheet = plan(raw);
      expect(sheet).toMatchObject({ custom: false, deals: 2, held: 20, conversations: 67, attempts: 400, daily: 25 });
      expect(sheet.raw?.conversations).toBeCloseTo(200 / 3);
      expect(sheet.measured).toEqual({ close: null, held: null, qualified: null });
      expect(sheet.done).toBeNull();
    }
    expect(plan('60000;30000;10;30;20;0')).toMatchObject({ custom: true, attempts: 334 });
    expect(plan('deals:2;30000;20;50;25;0')).toMatchObject({ custom: true, held: 10, conversations: 20, attempts: 80 });
    expect(plan('60000').attempts).toBe(400);
  });

  it('rejects fractional deal counts and partial or unusable settings', () => {
    for (const value of ['deals:1.5', 'deals:0', 'deals:', '60000;1', '60000;0;10;30;20;20', '2;100;0;10;20;20', '2;100;1;10;101;20']) {
      expect(monthlyTarget(value)).toEqual({ target: null, invalid: true });
    }
  });

  it('uses closed deals only for the deal goal, current commission receipts only for cash', () => {
    const deals = [
      { id: 'closed', stage: 'CLOSED', agreedAt: month.start, expected: 60_000 },
      { id: 'open', stage: 'AGREED', agreedAt: month.start, expected: 12_000 },
      { id: 'next', stage: 'CLOSED', agreedAt: month.end, expected: 1_000 },
    ];
    const receipts = [
      { purpose: 'BUYER_COMMISSION', amount: 40_000, paidAt: month.start },
      { purpose: 'SELLER_COMMISSION', amount: 5_000, paidAt: month.end },
      { purpose: 'DEPOSIT', amount: 100_000, paidAt: month.start },
      { purpose: 'BUYER_COMMISSION', amount: 0, paidAt: month.start },
    ] as const;
    const payments = receipts.map((row, index) => ({
      id: String(index), dealId: 'closed', ...datedReceipt({ ...row, dealId: 'closed' }),
    }));
    const cash = plan('60000', { deals, payments });
    expect(cash).toMatchObject({ actual: 40_000, gap: 20_000, attempts: 134 });
    expect(cash.sources.receipts).toEqual([{ entity: 'dealPayment', id: '0', dealId: 'closed', at: month.start, amount: 40_000 }]);
    expect(cash.sources.agreed.map((row) => row.id)).toEqual(['closed', 'open']);
    expect(plan('deals:2', { deals, payments })).toMatchObject({ actual: 1, gap: 1, attempts: 200 });
    expect(plan('deals:1', { deals, payments }).daily).toBe(0);
    expect(plan('60000', { deals, payments, month: cairoMonth(new Date(month.end)) }).actual).toBe(5000);
  });

  it('measures distinct buyers with dated evidence and keeps zero separate from unavailable', () => {
    const buyer = { id: 'a', name: null, deletedAt: null, mergedIntoId: null, buyerStage: 'QUALIFIED' };
    const call: BuyerObservation = {
      entity: 'call', entityId: 'phone', evidenceId: 'phone', buyerId: 'a', occurredAt: '2026-12-16T08:00:00Z',
      kind: 'call', status: 'BOOKED', provenance: 'recorded',
    };
    const booked: BuyerObservation = {
      ...call, entity: 'viewing', kind: 'booking', entityId: 'visit', evidenceId: 'book', occurredAt: '2026-12-16T09:45:00Z',
    };
    const qualified: BuyerObservation = {
      ...call, entity: 'person', kind: 'stage', entityId: 'a', status: 'QUALIFIED', occurredAt: '2026-12-16T09:30:00Z',
    };
    const held: BuyerObservation = {
      ...booked, kind: 'attendance', evidenceId: 'done', status: 'DONE', occurredAt: '2026-12-16T10:00:00Z',
    };
    const sheet = (...rows: BuyerObservation[]) => plan('60000', { history: buyerHistory([buyer], rows, new Map(), now) });
    const agreement: BuyerObservation = {
      ...call, entity: 'deal', entityId: 'sale', evidenceId: 'sale', kind: 'deal', status: 'AGREED',
    };
    for (const status of ['CONTRACT_SIGNED', 'FELL_THROUGH']) {
      const stage: BuyerObservation = { ...agreement, evidenceId: 'sale.stage', status, occurredAt: null, provenance: 'unknown' };
      expect(sheet(held, agreement, stage).measured.close).toEqual({ reached: 1, advanced: 0 });
    }
    const history = buyerHistory([buyer], [held, { ...agreement, occurredAt: null }], new Map(), now);
    expect(plan('deals:2', { history, deals: [{ id: 'sale', stage: 'CLOSED', agreedAt: null, expected: 100 }] }).measured.close).toBeNull();
    expect(sheet(call, booked, { ...qualified, occurredAt: null }).measured).toEqual({ close: null, held: null, qualified: null });
    expect(sheet(call, qualified, booked).measured.held).toEqual({ reached: 1, advanced: 0 });
    const result = sheet(call, { ...call, entityId: 'again', evidenceId: 'again' }, booked, qualified, held, { ...held, evidenceId: 'retry' });
    expect(result.done).toBe(2);
    expect(result.sources.bookings).toHaveLength(1);
    expect(result.sources.attendance).toHaveLength(1);
    expect(result.measured).toEqual({ qualified: { reached: 1, advanced: 1 }, held: { reached: 1, advanced: 1 }, close: { reached: 1, advanced: 0 } });
    expect(sheet({ ...call, occurredAt: '2026-12-16T11:00:00Z' }, qualified).measured.qualified?.advanced).toBe(0);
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
