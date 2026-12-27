import { type Money, egpAmount } from 'src/jobs/api';
import { type Purpose } from 'src/jobs/deal-money';
import { cairoDayKey, cairoMonthKey, type Month, type MonthlyTarget } from 'src/jobs/monthly-target';

type CollectionAccess = { canEditDue: boolean; canEditFollowUp: boolean };
type Receipt = { id: string; paidAt: string | null; amount: number };
type Bucket = 'unknown' | 'upcoming' | 'dueToday' | 'overdue';

export type CollectionDeal = {
  id: string;
  name: string | null;
  stage: string;
  updatedAt: string;
  agreedAt: string | null;
  collectionDueDate: string | null;
  collectionFollowUpDate: string | null;
  buyerExpected: Money;
  sellerExpected: Money;
};

export type CollectionRow = CollectionAccess & {
  uncertain?: boolean;
  disputedReceiptIds?: string[];
  id: string;
  name: string;
  agreedAt: string;
  updatedAt: string;
  dueDate: string | null;
  followUpDate: string | null;
  expected: number;
  collected: number;
  outstanding: number;
  status: Bucket | 'settled';
  paidLate: number;
  receipts: (Receipt & { late: boolean })[];
};

export type CollectionPeriod = Record<Bucket, number> & {
  uncertain?: boolean;
  month: string;
  rows: CollectionRow[];
  expected: number;
  collected: number;
  outstanding: number;
  paidLate: number;
};

export const collectionDate = (value: string | null) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
};

export type CollectionReport = MonthlyTarget & { collections: CollectionPeriod[] | null };

const statusOf = (outstanding: number, due: string | null, today: string) => {
  if (!outstanding) return 'settled';
  if (!due) return 'unknown';
  if (due === today) return 'dueToday';
  return due < today ? 'overdue' : 'upcoming';
};

type Incoming = Receipt & { dealId?: string; purpose: Purpose; uncertain?: boolean };

export const collectionPeriods = (
  month: Month, deals: CollectionDeal[], payments: Incoming[], access: CollectionAccess,
): CollectionPeriod[] => {
  const today = `${month.key}-${String(month.day).padStart(2, '0')}`;
  const previous = cairoMonthKey(new Date(Date.parse(month.start) - 1).toISOString())!;
  const keys = new Set([month.key, previous]);
  for (const deal of deals) {
    const key = cairoMonthKey(deal.agreedAt);
    if (key && key < previous && deal.stage !== 'FELL_THROUGH') keys.add(key);
  }
  const periods: CollectionPeriod[] = [...keys].sort().reverse().map((key) => ({
    month: key, rows: [], expected: 0, collected: 0, outstanding: 0, paidLate: 0,
    unknown: 0, upcoming: 0, dueToday: 0, overdue: 0,
  }));
  const byMonth = new Map(periods.map((period) => [period.month, period]));
  const byDeal = new Map<string, Incoming[]>();
  for (const payment of payments) {
    if (!payment.dealId || (!payment.uncertain && !(payment.amount > 0))) continue;
    if (payment.purpose !== 'BUYER_COMMISSION' && payment.purpose !== 'SELLER_COMMISSION') continue;
    const linked = byDeal.get(payment.dealId) ?? [];
    linked.push(payment);
    byDeal.set(payment.dealId, linked);
  }

  for (const deal of deals) {
    const { id, name, updatedAt, agreedAt } = deal;
    if (!agreedAt || deal.stage === 'FELL_THROUGH') continue;
    const key = cairoMonthKey(agreedAt);
    const period = key && byMonth.get(key);
    if (!period) continue;
    const buyer = egpAmount(deal.buyerExpected);
    const seller = egpAmount(deal.sellerExpected);
    const expected = (buyer ?? 0) + (seller ?? 0);
    const incoming = byDeal.get(id) ?? [];
    const disputed = incoming.filter((payment) => payment.uncertain);
    const uncertain = disputed.length > 0 || buyer === null || seller === null;
    const dueDate = collectionDate(deal.collectionDueDate);
    let paidBuyer = 0;
    let paidSeller = 0;
    let paidLate = 0;
    const receipts = incoming.filter((payment) => !payment.uncertain).map(({ id, paidAt, amount, purpose }) => {
      if (purpose === 'BUYER_COMMISSION') paidBuyer += amount;
      else paidSeller += amount;
      const date = cairoDayKey(paidAt);
      const late = Boolean(dueDate && date && date > dueDate);
      if (late) paidLate += amount;
      return { id, paidAt, amount, late };
    });
    const collected = paidBuyer + paidSeller;
    const owed = (purpose: Purpose, due: number | null, paid: number) =>
      due === null || disputed.some((payment) => payment.purpose === purpose) ? 0 : Math.max(0, due - Math.round(paid));
    const outstanding = owed('BUYER_COMMISSION', buyer, paidBuyer) + owed('SELLER_COMMISSION', seller, paidSeller);
    const status = uncertain && !outstanding ? 'unknown' : statusOf(outstanding, dueDate, today);
    if (uncertain) period.uncertain = true;
    period.rows.push({
      ...access, id, name: name ?? '', updatedAt, agreedAt, dueDate, followUpDate: collectionDate(deal.collectionFollowUpDate),
      expected, collected, outstanding, paidLate, receipts, status,
      ...(uncertain && { uncertain: true, canEditFollowUp: false, disputedReceiptIds: disputed.map((payment) => payment.id) }),
    });
    period.expected += expected;
    period.collected += collected;
    period.outstanding += outstanding;
    period.paidLate += paidLate;
    if (status !== 'settled') period[status] += outstanding;
  }
  return periods;
};
