// The three snooze choices of a decision, as times in the worker's or browser's local clock (the desktop's own).
export type SnoozeChoice = { label: string; until: Date };

export const snoozeChoices = (now: Date): SnoozeChoice[] => {
  const morning = (daysAhead: number) => {
    const date = new Date(now);
    date.setDate(date.getDate() + daysAhead);
    date.setHours(9, 0, 0, 0);
    return date;
  };
  return [
    { label: 'ساعة', until: new Date(now.getTime() + 3_600_000) },
    { label: 'بكرة الصبح', until: morning(1) },
    { label: 'الأسبوع الجاي', until: morning(7) },
  ];
};
