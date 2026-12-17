import { WON_OUTCOME, closeRate } from 'src/jobs/funnel-rates';

// الهدف الشهري on الفلوس (B11, #50): this month's commission target worked back into the deals and calls it takes,
// next to what this month actually brought. The target is the MONTHLY_TARGET setting (EGP of commission a month).

// The setting as typed in Settings: a whole or decimal number of EGP, with thousands commas, spaces and Arabic
// digits allowed. Empty: no target. Anything else (zero, words, 200k, 1e5) is written wrong, and the widget says so
// rather than quietly showing no target. Above ten billion is a typo, not a target.
export const MAX_TARGET = 10_000_000_000;
export type TargetSetting = { target: number | null; invalid: boolean };
export const monthlyTarget = (raw: string | undefined): TargetSetting => {
  const text = (raw ?? '')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
    .replace(/[,\s٬]/g, '');
  if (text === '') return { target: null, invalid: false };
  const value = /^\d+(\.\d+)?$/.test(text) ? Number(text) : Number.NaN;
  return value > 0 && value <= MAX_TARGET ? { target: value, invalid: false } : { target: null, invalid: true };
};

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
const keyOf = ({ year, month }: { year: number; month: number }) => `${year}-${String(month).padStart(2, '0')}`;

export const COMMISSION_PURPOSES = ['BUYER_COMMISSION', 'SELLER_COMMISSION'] as const;

// What the route reads. Deals are the live ones (not fell through), all time; payments are this month's commission
// payments; outcomes count every call ever made, and monthOutcomes this month's calls.
export type TargetInput = {
  target: number | null;
  targetInvalid: boolean;
  month: Month;
  deals: readonly { agreedAt: string | null; expected: number }[];
  // every deal ever made, fell-through ones too: a booking that led to a deal that later fell through was still
  // a booking that made a deal
  allDealCount: number;
  // every commission payment ever made; a payment with no paidAt yet belongs to no month
  payments: readonly { paidAt: string | null; amount: number }[];
  outcomes: Record<string, number>;
  monthOutcomes: Record<string, number>;
  // today's calls (Cairo day), a part of monthOutcomes
  todayOutcomes: Record<string, number>;
};

// The way back from the target: commission → deals (at the average commission a live deal brings) → booked calls
// (at bookings per deal made, fell-through deals included) → decided calls (at the close rate). A step is null while the history
// it divides by is empty, and so is everything after it.
export type TargetPlan = {
  averageCommission: number | null;
  dealsNeeded: number | null;
  bookingsPerDeal: number | null;
  bookedNeeded: number | null;
  closeRate: number | null;
  decidedNeeded: number | null;
};

// One month of شهر بشهر: the commission the deals agreed that month will bring, and the commission that came in
// that month. They are different deals: commission arrives weeks after the deal it is on.
export type MonthRow = { month: string; deals: number; expected: number; collected: number };
export const HISTORY_MONTHS = 12;

// Midnight Cairo time on the 1st of the oldest month شهر بشهر shows: nothing paid before it is read.
export const historyStart = (month: Month) => {
  const oldest = monthsBack(month, HISTORY_MONTHS)[HISTORY_MONTHS - 1];
  return new Date(cairoMonthStart(oldest.year, oldest.month)).toISOString();
};

export type MonthlyTarget = {
  month: string;
  day: number;
  days: number;
  target: number | null;
  // MONTHLY_TARGET has something in it that is not a number
  targetInvalid: boolean;
  // where collected should be by today if the month went evenly; null without a target
  pace: number | null;
  collected: number;
  // the commission the deals agreed this month will bring; it arrives later than the deal, so it is shown apart
  agreedExpected: number;
  deals: number;
  booked: number;
  decided: number;
  plan: TargetPlan;
  quota: DailyQuota;
  // newest first, from this month back to the first month with a deal or a payment, at most HISTORY_MONTHS
  months: MonthRow[];
};

// حصة النهارده on اليوم (#74): what is left of this month's plan, spread evenly over the days left, today
// included. What was left is counted at the start of today, so the number stays put while today's calls come in
// and `done` climbs to it. Null where the plan step is null (no target, or no history to work it back from).
export type QuotaStep = { needed: number | null; done: number };
export type DailyQuota = {
  daysLeft: number;
  // commission still missing for the month's target; 0 once it is reached; null without a target
  gap: number | null;
  // how far collected is behind the pace for today (negative: ahead); null without a target
  behind: number | null;
  booked: QuotaStep;
  decided: QuotaStep;
};

const perDay = (monthNeeded: number | null, monthDone: number, todayDone: number, daysLeft: number): QuotaStep => ({
  needed: monthNeeded === null ? null : Math.ceil(Math.max(0, monthNeeded - (monthDone - todayDone)) / daysLeft),
  done: todayDone,
});

const divide = (top: number, bottom: number) => (bottom > 0 ? top / bottom : null);
// Rounded to a millionth first, so a float like 4.0000000001 stays 4.
const roundUp = (value: number | null) => (value === null ? null : Math.ceil(Math.round(value * 1e6) / 1e6));

export const targetPlan = (target: number | null, input: Pick<TargetInput, 'deals' | 'allDealCount' | 'outcomes'>): TargetPlan => {
  const dealCount = input.deals.length;
  const averageCommission = divide(input.deals.reduce((sum, deal) => sum + deal.expected, 0), dealCount);
  // No booking recorded yet says nothing about how many a deal takes.
  const booked = input.outcomes[WON_OUTCOME] ?? 0;
  const bookingsPerDeal = booked > 0 ? divide(booked, Math.max(input.allDealCount, dealCount)) : null;
  const close = closeRate(input.outcomes).rate;
  const dealsNeeded = target === null || averageCommission === null || averageCommission === 0 ? null : roundUp(target / averageCommission);
  const bookedNeeded = dealsNeeded === null || bookingsPerDeal === null ? null : roundUp(dealsNeeded * bookingsPerDeal);
  const decidedNeeded = bookedNeeded === null || close === null || close === 0 ? null : roundUp(bookedNeeded / close);
  return { averageCommission, dealsNeeded, bookingsPerDeal, bookedNeeded, closeRate: close, decidedNeeded };
};

export const monthByMonth = (month: Month, input: Pick<TargetInput, 'deals' | 'payments'>): MonthRow[] => {
  const keys = monthsBack(month, HISTORY_MONTHS).map(keyOf);
  const rows = new Map(keys.map((key) => [key, { month: key, deals: 0, expected: 0, collected: 0 }]));
  for (const deal of input.deals) {
    const row = rows.get(cairoMonthKey(deal.agreedAt) ?? '');
    if (row) {
      row.deals += 1;
      row.expected += deal.expected;
    }
  }
  for (const payment of input.payments) {
    const row = rows.get(cairoMonthKey(payment.paidAt) ?? '');
    if (row) row.collected += payment.amount;
  }
  // Months before the office had anything are empty rows, not history: drop them, but always keep this month.
  const all = keys.map((key) => rows.get(key)!);
  let keep = 1;
  all.forEach((row, index) => {
    if (row.deals > 0 || row.collected > 0) keep = index + 1;
  });
  return all.slice(0, keep);
};

export const monthlyTargetReport = (input: TargetInput): MonthlyTarget => {
  const { month, target } = input;
  const monthClose = closeRate(input.monthOutcomes);
  const months = monthByMonth(month, input);
  const thisMonth = months[0];
  const todayClose = closeRate(input.todayOutcomes);
  const plan = targetPlan(target, input);
  // The quota divides by the plan as it stood this morning: today's calls change the rates the plan uses, and the
  // number must not move while today's calls come in.
  const morning = Object.fromEntries(Object.entries(input.outcomes).map(([outcome, count]) => [outcome, Math.max(0, count - (input.todayOutcomes[outcome] ?? 0))]));
  const morningPlan = targetPlan(target, { ...input, outcomes: morning });
  const collected = thisMonth.collected;
  const pace = target === null ? null : (target * month.day) / month.days;
  const daysLeft = Math.max(1, month.days - month.day + 1);
  return {
    month: month.key,
    day: month.day,
    days: month.days,
    target,
    targetInvalid: input.targetInvalid,
    pace,
    collected,
    agreedExpected: thisMonth.expected,
    deals: thisMonth.deals,
    booked: monthClose.won,
    decided: monthClose.decided,
    plan,
    months,
    quota: {
      daysLeft,
      gap: target === null ? null : Math.max(0, target - collected),
      behind: pace === null ? null : pace - collected,
      booked: perDay(morningPlan.bookedNeeded, monthClose.won, todayClose.won, daysLeft),
      decided: perDay(morningPlan.decidedNeeded, monthClose.decided, todayClose.decided, daysLeft),
    },
  };
};
