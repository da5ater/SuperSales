// A photo's shot, in display order: the photos table and the gallery both sort by this order.
export const SHOTS = [
  ['LIVING_ROOM', 'الريسبشن', 'blue'],
  ['BEDROOM', 'أوضة نوم', 'purple'],
  ['KITCHEN', 'المطبخ', 'orange'],
  ['BATH', 'الحمام', 'turquoise'],
  ['VIEW', 'الفيو', 'sky'],
  ['STREET', 'الشارع', 'yellow'],
  ['BUILDING', 'العمارة', 'green'],
  ['PAPERS', 'الورق', 'gray'],
] as const;

export const shotLabel = (value: string | null): string | null => SHOTS.find(([shot]) => shot === value)?.[1] ?? null;

// An empty or unknown shot ranks after every real one.
export const shotRank = (value: string | null): number => {
  const index = SHOTS.findIndex(([shot]) => shot === value);
  return index === -1 ? SHOTS.length : index;
};
