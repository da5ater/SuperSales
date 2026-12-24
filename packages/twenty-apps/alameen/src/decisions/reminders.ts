export const isReminder = (key: string) => /^crm\.(followUp\.due|lead\.(nudge|escalation))\./.test(key);

export const reasons = ['مستني رد العميل', 'طلب وقت تاني', 'محتاج أراجع البيانات'] as const;
export const correction = 'التذكير ده غلط · من غير تسجيل مكالمة';

export type Receipt = { source: string; note: string; at: string; pending?: boolean };

// Older marks store the source version verbatim. New reminders keep the reason on
// that same row, so a replay cannot append another log or change the lead.
export const receipt = (value: string | null): Receipt | null => {
  if (!value?.startsWith('{')) return null;
  try {
    const data = JSON.parse(value);
    if (typeof data.source === 'string' && typeof data.note === 'string' && Number.isFinite(Date.parse(data.at))) return data;
  } catch {
    return null;
  }
  return null;
};
