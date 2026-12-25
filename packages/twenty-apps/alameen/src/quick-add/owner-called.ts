// "مالك كلمنا" (B16): an owner phoned, one form makes the owner, the property and the listing. Pure: the route does
// the reads and writes around these rules. Plain imports only (twenty-sdk/define is stubbed in route bundles).
import { PROPERTY_TYPES } from 'src/fields/property-types';
import { typeFacts } from 'src/fields/type-facts';
import { asciiDigits, phoneKey } from 'src/jobs/phone';

export type PropertyTypeKey = (typeof PROPERTY_TYPES)[number][0];
export type DealType = 'SALE' | 'RENT';

export type OwnerCalledInput = {
  ownerName: string;
  phone: string;
  propertyType: PropertyTypeKey;
  areaId: string | null;
  street: string | null;
  sizeM2: number | null;
  floor: number | null;
  dealType: DealType;
  askingPrice: number | null;
};

export type ParseResult = { ok: true; input: OwnerCalledInput } | { ok: false; reason: string };

const TYPE_KEYS: readonly string[] = PROPERTY_TYPES.map(([key]) => key);
const TYPE_LABEL = new Map<string, string>(PROPERTY_TYPES.map(([key, label]) => [key, label]));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Stages that come before the call: a call moves them to CALL. Later stages are never moved back. A lost owner
// who calls back with a flat is talking to us again, unless they were lost as spam.
const BEFORE_CALL: readonly (string | null)[] = [null, 'STARTED', 'QUALIFIED', 'LOST'];

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const optionalText = (value: unknown) => text(value) || null;

// Empty is null; anything else must be a number (Arabic digits accepted), or the field is refused (NaN).
const optionalNumber = (value: unknown): number | null | typeof Number.NaN => {
  if (value === null || value === undefined) return null;
  const raw = typeof value === 'number' ? String(value) : asciiDigits(text(value)).replace(/[,٬\s]/g, '').replace('٫', '.');
  return raw === '' ? null : /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : Number.NaN;
};

export const offersFloor = (type: string) => type === 'HOUSE' || typeFacts(type).includes('floor');

export const parseOwnerCalled = (body: unknown): ParseResult => {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  const ownerName = text(raw.ownerName);
  if (!ownerName) return { ok: false, reason: 'اكتب اسم المالك' };

  const phone = text(raw.phone);
  if (!phone) return { ok: false, reason: 'اكتب رقم التليفون' };
  if (!phoneKey({ number: phone })) return { ok: false, reason: 'رقم التليفون مش مظبوط' };

  const propertyType = text(raw.propertyType) || 'APARTMENT';
  if (!TYPE_KEYS.includes(propertyType)) return { ok: false, reason: 'نوع العقار مش معروف' };

  const dealType = text(raw.dealType) || 'SALE';
  if (dealType !== 'SALE' && dealType !== 'RENT') return { ok: false, reason: 'اختار بيع ولا إيجار' };

  const areaId = optionalText(raw.areaId);
  if (areaId !== null && !UUID.test(areaId)) return { ok: false, reason: 'المنطقة مش معروفة' };

  const sizeM2 = optionalNumber(raw.sizeM2);
  if (Number.isNaN(sizeM2) || (sizeM2 !== null && (!Number.isInteger(sizeM2) || sizeM2 <= 0))) return { ok: false, reason: 'المساحة لازم تكون رقم صحيح أكبر من صفر' };

  const floor = offersFloor(propertyType) ? optionalNumber(raw.floor) : null;
  if (Number.isNaN(floor) || (floor !== null && !Number.isInteger(floor))) return { ok: false, reason: 'الدور لازم يكون رقم صحيح' };

  const askingPrice = optionalNumber(raw.askingPrice);
  if (Number.isNaN(askingPrice) || (askingPrice !== null && askingPrice <= 0)) return { ok: false, reason: 'السعر لازم يكون أكبر من صفر' };

  return {
    ok: true,
    input: { ownerName, phone, propertyType: propertyType as PropertyTypeKey, areaId, street: optionalText(raw.street), sizeM2, floor, dealType, askingPrice },
  };
};

export type ExistingOwner = { id: string; sellerStage: string | null; lostReason?: string | null };

export type PlannedPerson =
  | { reuse: string; sellerStage?: 'CALL' }
  | {
      create: {
        name: { firstName: string; lastName: string };
        phones: { primaryPhoneNumber: string; primaryPhoneCallingCode: string; primaryPhoneCountryCode: string };
        sellerStage: 'CALL';
      };
    };

export type OwnerCalledPlan = {
  person: PlannedPerson;
  property: { name: string; propertyType: PropertyTypeKey; areaId: string | null; street: string | null; sizeM2: number | null; floor: number | null };
  listing: { name: string; dealType: DealType; askingPrice: { amountMicros: number; currencyCode: 'EGP' } | null };
};

// "<type label> - <area name?> - <street?>": a missing part is left out with its dash.
export const propertyName = (propertyType: PropertyTypeKey, areaName: string | null, street: string | null) =>
  [TYPE_LABEL.get(propertyType) ?? propertyType, areaName, street].filter((part) => part).join(' - ');

// Egyptian numbers as the seed and Twenty's own form store them: national digits, +20, EG. Any other country keeps
// its full international key (+...) with no code, which phoneKey reads back to the same key.
const phoneFields = (key: string) =>
  key.startsWith('+20')
    ? { primaryPhoneNumber: key.slice(3), primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' }
    : { primaryPhoneNumber: key, primaryPhoneCallingCode: '', primaryPhoneCountryCode: '' };

export const planOwnerCalled = (input: OwnerCalledInput, existing: ExistingOwner | null, areaName: string | null = null): OwnerCalledPlan => {
  const [firstName, ...rest] = input.ownerName.split(/\s+/);
  const name = propertyName(input.propertyType, areaName, input.street);
  const key = phoneKey({ number: input.phone }) as string;

  const person: PlannedPerson = existing
    ? BEFORE_CALL.includes(existing.sellerStage) && existing.lostReason !== 'SPAM'
      ? { reuse: existing.id, sellerStage: 'CALL' }
      : { reuse: existing.id }
    : {
        create: {
          name: { firstName, lastName: rest.join(' ') },
          phones: phoneFields(key),
          sellerStage: 'CALL',
        },
      };

  return {
    person,
    property: { name, propertyType: input.propertyType, areaId: input.areaId, street: input.street, sizeM2: input.sizeM2, floor: input.floor },
    listing: {
      name,
      dealType: input.dealType,
      askingPrice: input.askingPrice === null ? null : { amountMicros: Math.round(input.askingPrice * 1_000_000), currencyCode: 'EGP' },
    },
  };
};
