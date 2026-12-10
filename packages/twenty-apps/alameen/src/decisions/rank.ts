import { type DecisionItem, type DecisionSpec, type Price } from 'src/command-center/contract';

const DAY_MS = 86_400_000;
// Past this many days overdue an item stops getting more urgent (doubling at 7 days, tripling here).
export const OVERDUE_CAP_DAYS = 14;
export const TOP = 50;

// 1 when the stake is unknown or not in pounds (nothing compares across currencies); otherwise it grows with
// the logarithm, so a 5M deal ranks higher than a 1M one without swamping everything else (1M is about 2.04,
// 5M about 2.71). A null currency counts as EGP, the way crm reads a price.
export const moneyWeight = ({ amount, currency }: Price) =>
  amount === null || (currency !== null && currency !== 'EGP') ? 1 : 1 + Math.log10(1 + amount / 100_000);

// The type's base urgency, growing up to x3 once the item is past its due time.
export const urgency = (item: Pick<DecisionItem, 'dueAt'>, spec: Pick<DecisionSpec, 'urgency'>, now: Date) => {
  if (item.dueAt === null) return spec.urgency;
  const daysOverdue = Math.max(0, now.getTime() - new Date(item.dueAt).getTime()) / DAY_MS;
  return spec.urgency * (1 + Math.min(daysOverdue, OVERDUE_CAP_DAYS) / 7);
};

export const score = (item: DecisionItem, spec: Pick<DecisionSpec, 'urgency'>, now: Date) =>
  moneyWeight(item.money) * urgency(item, spec, now);

// Highest score first, then the earlier due date (none last), then the key, so the order never wobbles.
export const byRank = (a: { score: number; dueAt: string | null; key: string }, b: typeof a) => {
  if (a.score !== b.score) return b.score - a.score;
  if (a.dueAt !== b.dueAt) {
    if (a.dueAt === null) return 1;
    if (b.dueAt === null) return -1;
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
  }
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
};
