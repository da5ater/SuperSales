import { READINESS_ITEMS } from 'src/vivia/readiness';
import { type Fact } from 'src/vivia/repair';

const total = READINESS_ITEMS.length;

export const progressText = (progress: number | null, missing: readonly string[], ready: boolean) => {
  if (progress == null) return 'لسه متراجعش';
  const done = total * progress;
  if (done !== total - missing.length || ready !== (done === total)) return 'محتاج مراجعة';
  return `${done}/${total}`;
};

export const parseFact = (field: Fact, raw: string): number | null | undefined => {
  const digits = raw.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  if (!digits) return null;
  const value = Number(digits);
  if (!/^\d+$/.test(digits) || value > 2147483647 || value < (field === 'floor' ? 0 : 1)) return undefined;
  return value;
};
