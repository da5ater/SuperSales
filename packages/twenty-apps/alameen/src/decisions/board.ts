import { type QueueEntry } from 'src/decisions/queue';

export const lanes = ['محتاج رد', 'مستني تأكيد', 'محتاج مراجعة'] as const;
export const laneOf = (entry: QueueEntry) => {
  if (entry.responseLine || entry.commentUrl || entry.type === 'booking.today' || entry.type.endsWith('.question')) return lanes[0];
  return entry.approveLabel ? lanes[1] : lanes[2];
};

export const columns = (items: QueueEntry[], ranked: boolean, dueOnly: boolean, now: Date) => {
  const shown = items.filter((entry) => !dueOnly || (entry.dueAt && Date.parse(entry.dueAt) <= now.getTime()));
  return ranked ? [{ title: 'بالأولوية', items: shown }]
    : lanes.map((title) => ({ title, items: shown.filter((entry) => laneOf(entry) === title) }));
};
