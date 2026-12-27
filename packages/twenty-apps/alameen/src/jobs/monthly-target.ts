import { type BuyerHistory } from 'src/jobs/buyer-history';
import { closeRate } from 'src/jobs/funnel-rates';
import { monthlyWorksheet, type PlanSettings, type Worksheet } from 'src/jobs/monthly-plan';

export { MAX_TARGET, monthlyTarget, type TargetSetting } from 'src/jobs/monthly-plan';

// The office works on Cairo time, so "this month" starts at midnight on the 1st there, whatever the worker's clock.
export const TIME_ZONE = 'Africa/Cairo';

export type Month = { key: string; start: string; end: string; day: number; days: number };

const wallClock = (instant: number) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, Number(part.value)]),
  );
  return { year: parts.year, month: parts.month, day: parts.day, asUtc: Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) };
};

// Midnight Cairo time on the 1st of (year, month), as a UTC instant. The offset is read at the guess itself, so a
// month that starts inside summer time gets the summer offset.
// The offset is read twice: first at the guess, then at the first answer, so a day that starts at a summer-time
// change (Egypt moves at midnight) gets the offset in force at its own midnight.
const cairoMidnight = (year: number, month: number, day: number) => {
  const guess = Date.UTC(year, month - 1, day);
  const first = guess - (wallClock(guess).asUtc - guess);
  return guess - (wallClock(first).asUtc - first);
};
const cairoMonthStart = (year: number, month: number) => cairoMidnight(year, month, 1);

// Today in Cairo, midnight to midnight, as UTC instants: the day the quota on اليوم counts calls in.
export const cairoDay = (now: Date) => {
  const { year, month, day } = wallClock(now.getTime());
  return { start: new Date(cairoMidnight(year, month, day)).toISOString(), end: new Date(cairoMidnight(year, month, day + 1)).toISOString() };
};

export const cairoMonth = (now: Date): Month => {
  const { year, month, day } = wallClock(now.getTime());
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  return {
    key: `${year}-${String(month).padStart(2, '0')}`,
    start: new Date(cairoMonthStart(year, month)).toISOString(),
    end: new Date(cairoMonthStart(next.year, next.month)).toISOString(),
    day,
    days: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
};

// The Cairo month an instant falls in, as 'YYYY-MM'; null for a missing or unreadable date.
export const cairoMonthKey = (instant: string | null) => {
  const time = instant ? Date.parse(instant) : Number.NaN;
  if (!Number.isFinite(time)) return null;
  const { year, month } = wallClock(time);
  return `${year}-${String(month).padStart(2, '0')}`;
};

// The (year, month) pairs of the `count` months that end with `month`, newest first.
const monthsBack = (month: Month, count: number) => {
  const [year, number] = month.key.split('-').map(Number);
  return Array.from({ length: count }, (_, back) => {
    const index = year * 12 + (number - 1) - back;
    return { year: Math.floor(index / 12), month: (index % 12) + 1 };
  });
};
export const cairoDayKey = (instant: string | null) => {
  const time = Date.parse(instant ?? '');
  if (!Number.isFinite(time)) return null;
  const date = wallClock(time);
  return `${keyOf(date)}-${String(date.day).padStart(2, '0')}`;
};

const keyOf = ({ year, month }: { year: number; month: number }) => `${year}-${String(month).padStart(2, '0')}`;

export type TargetInput = Partial<PlanSettings> & {
  target: number | null;
  targetInvalid: boolean;
  month: Month;
  history?: BuyerHistory | null;
  deals: readonly { id?: string; stage?: string; agreedAt: string | null; expected: number }[];
  payments: readonly { id?: string; dealId?: string; paidAt: string | null; amount: number; uncertain?: boolean }[];
  monthOutcomes: Record<string, number>;
  todayOutcomes: Record<string, number>;
};

// One month of شهر بشهر: the commission the deals agreed that month will bring, and the commission that came in
// that month. They are different deals: commission arrives weeks after the deal it is on.
type Gross = { collected: number; uncertain?: boolean; disputedReceiptIds?: string[] };
export type MonthRow = Gross & { month: string; deals: number; expected: number };
export const HISTORY_MONTHS = 12;

export const historyStart = (month: Month) => {
  const oldest = monthsBack(month, HISTORY_MONTHS)[HISTORY_MONTHS - 1];
  return new Date(cairoMonthStart(oldest.year, oldest.month)).toISOString();
};

export type MonthlyTarget = Gross & {
  month: string;
  day: number;
  days: number;
  target: number | null;
  targetInvalid: boolean;
  // where collected should be by today if the month went evenly; null without a target
  pace: number | null;
  // the commission the deals agreed this month will bring; it arrives later than the deal, so it is shown apart
  agreedExpected: number;
  deals: number;
  booked: number;
  decided: number;
  worksheet: Worksheet;
  quota: DailyQuota;
  // newest first, from this month back to the first month with a deal or a payment, at most HISTORY_MONTHS
  months: MonthRow[];
};

export type QuotaStep = { done: number };
export type DailyQuota = {
  daysLeft: number;
  gap: number | null;
  behind: number | null;
  booked: QuotaStep;
  decided: QuotaStep;
};

export const monthByMonth = (month: Month, input: Pick<TargetInput, 'deals' | 'payments'>): MonthRow[] => {
  const keys = monthsBack(month, HISTORY_MONTHS).map(keyOf);
  const rows = new Map<string, MonthRow>(keys.map((key) => [key, { month: key, deals: 0, expected: 0, collected: 0 }]));
  for (const deal of input.deals) {
    const row = rows.get(cairoMonthKey(deal.agreedAt) ?? '');
    if (row) {
      row.deals += 1;
      row.expected += deal.expected;
    }
  }
  for (const payment of input.payments) {
    const row = rows.get(cairoMonthKey(payment.paidAt) ?? '');
    if (!row) continue;
    if (payment.uncertain) {
      row.uncertain = true;
      if (payment.id) (row.disputedReceiptIds ??= []).push(payment.id);
    } else row.collected += payment.amount;
  }
  // Months before the office had anything are empty rows, not history: drop them, but always keep this month.
  const all = keys.map((key) => rows.get(key)!);
  let keep = 1;
  all.forEach((row, index) => {
    if (row.deals > 0 || row.collected > 0 || row.uncertain) keep = index + 1;
  });
  return all.slice(0, keep);
};

export const monthlyTargetReport = (input: TargetInput): MonthlyTarget => {
  const { month, target } = input;
  const monthClose = closeRate(input.monthOutcomes);
  const months = monthByMonth(month, input);
  const thisMonth = months[0];
  const todayClose = closeRate(input.todayOutcomes);
  const pace = target === null ? null : (target * month.day) / month.days;
  const daysLeft = Math.max(1, month.days - month.day + 1);
  const [year, number] = month.key.split('-').map(Number);
  const worksheet = monthlyWorksheet(input, thisMonth, daysLeft, cairoMidnight(year, number, month.day));
  return {
    month: month.key,
    day: month.day,
    days: month.days,
    target,
    targetInvalid: input.targetInvalid,
    pace,
    collected: thisMonth.collected,
    ...(thisMonth.uncertain && { uncertain: true, disputedReceiptIds: thisMonth.disputedReceiptIds }),
    agreedExpected: thisMonth.expected,
    deals: thisMonth.deals,
    booked: monthClose.won,
    decided: monthClose.decided,
    worksheet,
    months,
    quota: {
      daysLeft,
      gap: worksheet.gap,
      behind: pace === null || worksheet.gap === null ? null : pace - worksheet.actual,
      booked: { done: todayClose.won },
      decided: { done: todayClose.decided },
    },
  };
};
