// The reply Mohamed sends to a request post (B15): which template fits and its Arabic text, pure. Every draft
// carries the post's source code in a WhatsApp link, so a buyer who writes says which post brought them. The
// poster's name is never in a draft: we keep none (#49).
import { type OfferFields, type Sorted, type WishFields } from 'src/groups/sort';
import { PROPERTY_TYPES } from 'src/fields/property-types';

export type ReplyTemplate = 'MATCH' | 'BROKER' | 'NO_MATCH';

export const chooseTemplate = (sorted: Pick<Sorted, 'wantsBroker'>, matches: number): ReplyTemplate =>
  sorted.wantsBroker ? 'BROKER' : matches > 0 ? 'MATCH' : 'NO_MATCH';

// G- and the first eight hex digits of the post's row id: short enough to type into WhatsApp, and four billion
// codes, so two posts sharing one is not a worry.
export const sourceCode = (postRowId: string) => `G-${postRowId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

// A WhatsApp number as wa.me takes it: digits only, an Egyptian 01xxxxxxxxx with its country code. Null when empty.
export const whatsappDigits = (number: string | null | undefined): string | null => {
  const digits = (number ?? '').replace(/\D/g, '').replace(/^00/, '');
  if (!digits) return null;
  return digits.length === 11 && digits.startsWith('01') ? `2${digits}` : digits;
};

export const whatsappLink = (digits: string, code: string) => `https://wa.me/${digits}?text=${encodeURIComponent(`كود ${code}`)}`;

export const NO_WHATSAPP_NOTE = '(مفيش رقم واتساب في إعدادات التطبيق: حط WHATSAPP_NUMBER عشان اللينك يتحط هنا)';

// 5000000 → "5 مليون", 1500000 → "1.5 مليون", 500000 → "500 ألف", 3000 → "3,000 ج".
export const egpWords = (value: number) => {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))} مليون`;
  if (value >= 100_000) return `${Number((value / 1000).toFixed(0))} ألف`;
  return `${value.toLocaleString('en-US')} ج`;
};

const TYPE_LABEL: Record<string, string> = Object.fromEntries(PROPERTY_TYPES.map(([key, label]) => [key, label]));

const typesLine = (types: readonly string[]) => {
  if (!types.length) return 'عقار';
  // A plain ارض asks for either kind of land.
  if (types.length === 2 && types.includes('BUILDING_LAND') && types.includes('AGRICULTURAL_LAND')) return 'أرض';
  return types.map((type) => TYPE_LABEL[type] ?? type).join(' أو ');
};

// An Area's name as people say it: "وسط البلد - دسوق (عينة)" is وسط البلد.
const shortArea = (name: string) => name.replace(/\([^)]*\)/g, '').split(' - ')[0].trim();

// The wish in one short line, the Wish's name: "أرض في شارع الجيش لحد 5 مليون".
export const wishLine = (wish: WishFields | null): string => {
  if (!wish) return 'عايز سمسار';
  const areas = wish.areaNames.map(shortArea);
  const money =
    wish.budgetMin !== null && wish.budgetMax !== null
      ? ` من ${egpWords(wish.budgetMin)} لـ ${egpWords(wish.budgetMax)}`
      : wish.budgetMax !== null
        ? ` لحد ${egpWords(wish.budgetMax)}`
        : '';
  return `${typesLine(wish.propertyTypes)}${wish.dealType === 'RENT' ? ' إيجار' : ''}${areas.length ? ` في ${areas.join(' أو ')}` : ''}${money}`;
};

const PER_UNIT = { TOTAL: '', PER_M2: ' للمتر', PER_QIRAT: ' للقيراط' } as const;

// The offer in one short line, the Sighting's name: "شقة للبيع في وسط البلد 120 م² بـ 1.8 مليون". Nothing about
// who posted it (#49).
export const offerLine = (offer: OfferFields): string => {
  const type = offer.propertyType ? (TYPE_LABEL[offer.propertyType] ?? offer.propertyType) : 'عقار';
  const area = offer.areaName ? ` في ${shortArea(offer.areaName)}` : '';
  const size = offer.sizeM2 ? ` ${offer.sizeM2} م²` : '';
  const unit = PER_UNIT[offer.priceUnit] || (offer.dealType === 'RENT' ? ' في الشهر' : '');
  const price = typeof offer.price === 'number' ? ` بـ ${egpWords(offer.price)}${unit}` : '';
  return `${type} ${offer.dealType === 'RENT' ? 'للإيجار' : 'للبيع'}${area}${size}${price}`;
};

export const draftReply = ({
  template,
  code,
  whatsapp,
  wish,
  matches,
}: {
  template: ReplyTemplate;
  code: string;
  whatsapp: string | null | undefined;
  wish: WishFields | null;
  matches: number;
}): string => {
  const digits = whatsappDigits(whatsapp);
  const contact = digits ? whatsappLink(digits, code) : NO_WHATSAPP_NOTE;
  const body = {
    MATCH: `أهلاً بحضرتك، عندنا ${matches === 1 ? 'عرض مناسب' : `${matches} عروض مناسبة`} لطلبك (${wishLine(wish)}). كلمنا واتساب وقول الكود ${code} ونبعتلك التفاصيل والصور:`,
    BROKER: `أهلاً بحضرتك، احنا عقارات الأمين في دسوق ونقدر نساعدك. ابعتلنا واتساب بالكود ${code} وقولنا محتاج إيه:`,
    NO_MATCH: `أهلاً بحضرتك، لسه مفيش عندنا حاجة مطابقة لطلبك (${wishLine(wish)})، بس هسأل الناس اللي معايا وأرجعلك. ابعتلنا واتساب بالكود ${code} عشان نبلغك أول ما نلاقي:`,
  }[template];
  return `${body}\n${contact}`;
};
