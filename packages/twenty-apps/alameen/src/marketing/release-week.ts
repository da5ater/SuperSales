import type { Release } from 'src/marketing/release-contract';

export const releaseWeeks = (entries: Release[]) => {
  const weeks = new Map<string, Release[]>();
  for (const entry of [...entries].sort((a, b) => a.cairo.localeCompare(b.cairo))) {
    const saturday = new Date(entry.cairo.slice(0, 10));
    saturday.setUTCDate(saturday.getUTCDate() - (saturday.getUTCDay() + 1) % 7);
    const key = saturday.toISOString().slice(0, 10);
    const week = weeks.get(key);
    if (week) week.push(entry);
    else weeks.set(key, [entry]);
  }
  return [...weeks];
};
