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
const cairoMonthStart = (year: number, month: number) => {
  const guess = Date.UTC(year, month - 1, 1);
  return guess - (wallClock(guess).asUtc - guess);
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

export const COMMISSION_PURPOSES = ['BUYER_COMMISSION', 'SELLER_COMMISSION'] as const;

// What the route reads. Deals are the live ones (not fell through), all time; payments are this month's commission
// payments; outcomes count every call ever made, and monthOutcomes this month's calls.
export type TargetInput = {
  target: number | null;
  targetInvalid: boolean;
  month: Month;
  deals: readonly { agreedAt: string; expected: number }[];
  // every deal ever made, fell-through ones too: a booking that led to a deal that later fell through was still
  // a booking that made a deal
  allDealCount: number;
  monthCollected: number;
  outcomes: Record<string, number>;
  monthOutcomes: Record<string, number>;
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
};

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

export const monthlyTargetReport = (input: TargetInput): MonthlyTarget => {
  const { month, target } = input;
  const [start, end] = [Date.parse(month.start), Date.parse(month.end)];
  const inMonth = input.deals.filter((deal) => {
    const agreed = Date.parse(deal.agreedAt);
    return agreed >= start && agreed < end;
  });
  const monthClose = closeRate(input.monthOutcomes);
  return {
    month: month.key,
    day: month.day,
    days: month.days,
    target,
    targetInvalid: input.targetInvalid,
    pace: target === null ? null : (target * month.day) / month.days,
    collected: input.monthCollected,
    agreedExpected: inMonth.reduce((sum, deal) => sum + deal.expected, 0),
    deals: inMonth.length,
    booked: monthClose.won,
    decided: monthClose.decided,
    plan: targetPlan(target, input),
  };
};
