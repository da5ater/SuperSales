import { READINESS_ITEMS, type ReadinessItem } from 'src/vivia/readiness';

export type Fact = 'floor' | 'rooms';
export type Property = { id: string; floor: number | null; rooms: number | null };
export type Listing = { id: string; updatedAt: string; propertyId: string | null; limitedReplies: string | null; viviaCheckedAt: string | null; lastConfirmedAt: string | null; viviaReady: boolean; viviaMissing: ReadinessItem[]; viviaProgress: number | null };
export type Checklist = Listing & { property: Property | null; editable: Fact[]; canManageReplies: boolean; repliesEnabled: boolean };
export type GapOption = { id: string; name: string; version?: string; usable?: boolean };
export type RepairResult =
  | { ok: false; reason: 'invalid' | 'access' | 'changed' | 'paused' | 'permissionUnchecked' | 'savedRelinked' | 'savedUnchecked' }
  | { ok: true; checklist: Checklist; saved: boolean; checked: boolean; preview?: string; options?: { items: GapOption[]; version: string; canUpload?: boolean }; mediaId?: string };

const total = READINESS_ITEMS.length;

export const progressText = (progress: number | null, missing: readonly string[], ready: boolean) => {
  if (progress == null) return 'لسه متراجعش';
  const done = total * progress;
  if (done !== total - missing.length || ready !== (done === total)) return 'محتاج مراجعة';
  return `${done}/${total}`;
};

export const validFact = (field: Fact, value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= (field === 'floor' ? 0 : 1) && value <= 2147483647;

export const parseFact = (field: Fact, raw: string): number | null | undefined => {
  const digits = raw.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  if (!digits) return null;
  const value = Number(digits);
  return /^\d+$/.test(digits) && validFact(field, value) ? value : undefined;
};
