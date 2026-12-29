import { PROPERTY_TYPES } from 'src/fields/property-types';
import { type TypeFact } from 'src/fields/type-facts';
import { readinessItems, type ReadinessItem } from 'src/vivia/readiness';

export type Fact = TypeFact | 'propertyType';
type NumericFact = 'floor' | 'rooms';
type TextFact = Exclude<TypeFact, NumericFact>;
export type Property = { id: string; propertyType: (typeof PROPERTY_TYPES)[number][0] } &
  Record<NumericFact, number | null> & Record<TextFact, string | null>;
export type Listing = { id: string; updatedAt: string; propertyId: string | null; limitedReplies: string | null; viviaCheckedAt: string | null; lastConfirmedAt: string | null; viviaReady: boolean; viviaMissing: ReadinessItem[]; viviaProgress: number | null };
export type Checklist = Listing & {
  status?: string; canChangeStatus?: boolean; replyScope?: string; confirmationFresh?: boolean;
  name?: string; publicClips?: GapOption[]; internalClip?: string | null; english?: boolean; property: Property | null; editable: Fact[]; canManageReplies: boolean; repliesEnabled: boolean };
export type GapOption = { id: string; name: string; version?: string; usable?: boolean; previewUrl?: string };
export type RepairResult =
  | { ok: false; reason: 'invalid' | 'access' | 'changed' | 'paused' | 'permissionUnchecked' | 'savedRelinked' | 'savedUnchecked' }
  | { ok: true; checklist: Checklist; saved: boolean; checked: boolean; preview?: string; options?: { items: GapOption[]; version: string; canUpload?: boolean }; mediaId?: string };

export const progressText = (progress: number | null, missing: readonly string[], ready: boolean, propertyType?: string | null) => {
  if (progress == null) return 'لسه متراجعش';
  const items: readonly string[] = readinessItems(propertyType, missing.includes('PROPERTY_TYPE') || propertyType !== undefined);
  const total = items.length;
  const done = total - missing.length;
  if (missing.some((item) => !items.includes(item)) || Math.abs(progress - done / total) > 1e-9 || ready !== (done === total)) return 'محتاج مراجعة';
  return `${done}/${total}`;
};

export const validFact = (field: NumericFact, value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= (field === 'floor' ? 0 : 1) && value <= 2147483647;

export const validEdit = (field: Fact, value: unknown) => {
  if (field === 'propertyType') return PROPERTY_TYPES.some(([key]) => key === value);
  if (value === null) return true;
  if (field === 'floor' || field === 'rooms') return validFact(field, value);
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 250;
};

export function parseFact(field: NumericFact, raw: string): number | null | undefined;
export function parseFact(field: Fact, raw: string): string | number | null | undefined;
export function parseFact(field: Fact, raw: string) {
  const text = raw.trim();
  if (field !== 'floor' && field !== 'rooms') return validEdit(field, text || null) ? text || null : undefined;
  const digits = text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  if (!digits) return null;
  const value = Number(digits);
  return /^\d+$/.test(digits) && validFact(field, value) ? value : undefined;
}
