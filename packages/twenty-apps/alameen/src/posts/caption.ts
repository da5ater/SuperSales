import { PROPERTY_TYPES } from 'src/objects/property.object';
import { type ViviaContext } from 'src/vivia/context';

// The draft post's Arabic caption, written only from what Vivia may say: it takes her context
// (buildViviaContext copies sayable fields and nothing else), so a private field such as the price floor,
// the owner or our notes cannot reach a post. Mohamed edits it on the post before publishing.

const TYPE_LABEL: Record<string, string> = Object.fromEntries(PROPERTY_TYPES.map(([key, label]) => [key, label]));

// Property.finishing's options (src/objects/property.object.ts); caption.spec checks the two stay alike.
export const FINISHING_LABEL: Record<string, string> = {
  ON_BRICK: 'على الطوب',
  HALF: 'نص تشطيب',
  THREE_QUARTERS: 'تلت تربع',
  LUX: 'لوكس',
  SUPER_LUX: 'سوبر لوكس',
  ULTRA_LUX: 'ألترا لوكس',
  KEY_READY: 'ع المفتاح',
  FIRST_OCCUPANT: 'أول ساكن / غير مجروحة',
};

type Money = { amountMicros: number | string | null; currencyCode: string | null } | null;

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const priceText = (money: Money): string | null => {
  if (money?.amountMicros === null || money?.amountMicros === undefined) return null;
  const amount = Math.round(Number(money.amountMicros) / 1_000_000);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return `${amount.toLocaleString('en-US')} ${money.currencyCode === 'EGP' || money.currencyCode === null ? 'جنيه' : money.currencyCode}`;
};

const floorText = (floor: number) => (floor === 0 ? 'الدور الأرضي' : `الدور ${floor}`);

// A lead sends this keyword to the page, which tells us which post brought them.
export const ctaLine = (keyword: string) => `📩 ابعتلنا كلمة «${keyword}» على الخاص وهنرد عليك بكل التفاصيل`;

export const draftCaption = ({ listing, property }: Pick<ViviaContext, 'listing' | 'property'>, keyword: string): string => {
  const rent = listing.dealType === 'RENT';
  const type = TYPE_LABEL[text(property?.propertyType) ?? ''] ?? 'عقار';
  const area = text((property?.area as { name?: unknown } | null | undefined)?.name);
  const headline = `🏠 ${type} ${rent ? 'للإيجار' : 'للبيع'}${area ? ` في ${area}` : ''}`;

  const size = number(property?.sizeM2);
  const rooms = number(property?.rooms);
  const floor = number(property?.floor);
  const facts = [size === null ? null : `${size} متر`, rooms === null ? null : `${rooms} أوض`, floor === null ? null : floorText(floor)].filter(Boolean);

  const finishing = FINISHING_LABEL[text(property?.finishing) ?? ''];
  const extras = [finishing ? `تشطيب ${finishing}` : null, property?.lift === 'WORKS' ? 'فيه أسانسير' : null].filter(Boolean);

  const price = priceText(listing.askingPrice as Money);
  const downPayment = number(listing.downPaymentPercent);
  const years = number(listing.installmentYears);
  const priceLine = price
    ? `💰 ${rent ? 'الإيجار' : 'السعر'}: ${price}${rent ? ' في الشهر' : ''}${listing.negotiable === true ? ' (قابل للتفاوض)' : ''}`
    : null;
  const installments = downPayment !== null && years !== null ? `🗓️ مقدم ${downPayment}% والباقي على ${years} سنين` : null;

  return [
    headline,
    facts.length ? `📐 ${facts.join(' · ')}` : null,
    extras.length ? `✨ ${extras.join(' · ')}` : null,
    priceLine,
    installments,
    '',
    ctaLine(keyword),
  ]
    .filter((line) => line !== null)
    .join('\n');
};
