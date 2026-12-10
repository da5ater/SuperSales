import { type Price } from 'src/command-center/contract';

const DAY_MS = 86_400_000;

// "1,200,000 ج": pounds, with the currency code when it is another one; nothing when the stake is unknown.
export const moneyText = ({ amount, currency }: Price) =>
  amount === null ? null : `${Math.round(amount).toLocaleString('en-US')} ${currency === null || currency === 'EGP' ? 'ج' : currency}`;

// Arabic count word for days: يوم, يومين, ٣ أيام to ١٠ أيام, ١١ يوم and up.
const daysWord = (days: number) => {
  const digits = days.toLocaleString('ar-EG');
  if (days === 1) return 'يوم';
  if (days === 2) return 'يومين';
  return days <= 10 ? `${digits} أيام` : `${digits} يوم`;
};

// متأخر ٣ أيام once a full day is past, النهارده for what is due today (or later today), nothing without a date.
export const dueText = (dueAt: string | null, now: Date) => {
  if (dueAt === null) return null;
  const late = Math.floor((now.getTime() - new Date(dueAt).getTime()) / DAY_MS);
  return late >= 1 ? `متأخر ${daysWord(late)}` : 'النهارده';
};
