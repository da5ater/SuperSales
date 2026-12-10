import { type Price } from 'src/command-center/contract';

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

// Calendar days, local: the queue reads "today" as the local day, so a follow-up due yesterday at 18:00 is a day
// late at 09:00, not "today" for want of 24 hours. Noon-anchored so a daylight-saving day does not skip one.
const localDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime();

// متأخر ٣ أيام from the day after it was due, النهارده for what is due today (or later), nothing without a date.
export const dueText = (dueAt: string | null, now: Date) => {
  if (dueAt === null) return null;
  const late = Math.round((localDay(now) - localDay(new Date(dueAt))) / 86_400_000);
  return late >= 1 ? `متأخر ${daysWord(late)}` : 'النهارده';
};
