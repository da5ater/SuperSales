// What the sorter says about one Facebook group post (B15, #77), and the parser every answer from a model goes
// through. The rules sorter (src/groups/rules.ts) and the AI provider's (src/groups/llm.ts) return the same shape.
import { PROPERTY_TYPES } from 'src/objects/property.object';

export const POST_LABELS = ['REQUEST', 'LISTING', 'BROKER', 'NOISE'] as const;
export type PostLabel = (typeof POST_LABELS)[number];

export type PropertyType = (typeof PROPERTY_TYPES)[number][0];
export const PROPERTY_TYPE_KEYS: readonly PropertyType[] = PROPERTY_TYPES.map(([key]) => key);

export type PaymentMode = 'CASH' | 'INSTALLMENTS' | 'EITHER';

// What a request post asks for, in the Wish's own terms. Money in whole EGP (a month's rent for RENT).
export type WishFields = {
  dealType: 'SALE' | 'RENT';
  propertyTypes: PropertyType[];
  // Names of our Area records, exactly as the sorter was given them.
  areaNames: string[];
  budgetMax: number | null;
  budgetMin: number | null;
  paymentMode: PaymentMode;
  sizeM2: number | null;
};

export type Sorted = {
  label: PostLabel;
  // The poster asks for a broker or an office number rather than a property.
  wantsBroker: boolean;
  // Only for a REQUEST that names something to look for; null otherwise.
  wish: WishFields | null;
};

// `id` is what the post's sortedBy records: `rules`, or `llm:<model>`.
export type Sorter = { id: string; sort: (text: string) => Promise<Sorted> };

const fail = (why: string): never => {
  throw new Error(`sorter answer: ${why}`);
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// A positive amount, or null. A model may send "5000000" as a string; anything else that is not a number fails.
const amount = (value: unknown, field: string): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'string' ? Number(value.replace(/,/g, '')) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return fail(`${field} is ${JSON.stringify(value)}`);
  return number > 0 ? number : null;
};

// A budget outside 1,000 to 10,000,000,000 EGP is a misread (a phone number, a typo), not a budget: dropped, so the
// wish matches more widely and its money still fits Twenty's amountMicros. A reversed range is put in order.
export const MIN_BUDGET = 1_000;
export const MAX_BUDGET = 10_000_000_000;
export const budgetRange = (budgetMin: number | null, budgetMax: number | null): { budgetMin: number | null; budgetMax: number | null } => {
  const [min, max] = [budgetMin, budgetMax].map((value) => (value !== null && value >= MIN_BUDGET && value <= MAX_BUDGET ? value : null));
  return min !== null && max !== null && min > max ? { budgetMin: max, budgetMax: min } : { budgetMin: min, budgetMax: max };
};

const strings = (value: unknown, field: string): string[] => {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return fail(`${field} is not a list of strings`);
  return value as string[];
};

const parseWish = (raw: unknown, areaNames: readonly string[] | null): WishFields | null => {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return fail('wish is not an object');
  const dealType = raw.dealType ?? 'SALE';
  if (dealType !== 'SALE' && dealType !== 'RENT') return fail(`dealType is ${JSON.stringify(dealType)}`);
  const paymentMode = raw.paymentMode ?? 'EITHER';
  if (paymentMode !== 'CASH' && paymentMode !== 'INSTALLMENTS' && paymentMode !== 'EITHER') return fail(`paymentMode is ${JSON.stringify(paymentMode)}`);
  // A type or an area the app does not know is dropped, not guessed at: the wish then matches more widely.
  const propertyTypes = strings(raw.propertyTypes, 'propertyTypes').filter((t): t is PropertyType => PROPERTY_TYPE_KEYS.includes(t as PropertyType));
  const names = strings(raw.areaNames, 'areaNames');
  return {
    dealType,
    propertyTypes: [...new Set(propertyTypes)],
    areaNames: [...new Set(areaNames ? names.filter((name) => areaNames.includes(name)) : names)],
    ...budgetRange(amount(raw.budgetMin, 'budgetMin'), amount(raw.budgetMax, 'budgetMax')),
    paymentMode,
    sizeM2: amount(raw.sizeM2, 'sizeM2'),
  };
};

// Validates whatever a model answered (JSON text or an object). Bad JSON, an unknown label or a field of the
// wrong kind throws: the sort job leaves that post unsorted and counts it. `areaNames`, when given, keeps only
// names of our own areas.
export const parseSorted = (raw: unknown, areaNames: readonly string[] | null = null): Sorted => {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return fail(`not JSON: ${raw.slice(0, 80)}`);
    }
  }
  if (!isRecord(value)) return fail('not an object');
  if (!POST_LABELS.includes(value.label as PostLabel)) return fail(`unknown label ${JSON.stringify(value.label)}`);
  const label = value.label as PostLabel;
  const wantsBroker = value.wantsBroker ?? false;
  if (typeof wantsBroker !== 'boolean') return fail('wantsBroker is not a boolean');
  return { label, wantsBroker, wish: label === 'REQUEST' ? parseWish(value.wish, areaNames) : null };
};
