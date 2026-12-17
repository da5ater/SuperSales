// The local sorter: phrase rules over Egyptian Arabic, no network. It stands in for the AI provider when no key
// is set, and is the yardstick the provider is measured against (src/groups/eval.ts). Every phrase below is
// written as people write it and normalised the same way as the post, so spelling variants meet.
import {
  budgetRange,
  type OfferFields,
  type PaymentMode,
  type PostLabel,
  type PriceUnit,
  type PropertyType,
  type Sorted,
  type Sorter,
  sizeOrNull,
  type WishFields,
} from 'src/groups/sort';
import { QIRAT_M2 } from 'src/jobs/market';

const FEDDAN_M2 = 24 * QIRAT_M2;

// Arabic-Indic digits to 0-9, the alef, ya and ta marbuta variants to one letter, no tatweel or diacritics.
export const normalize = (text: string): string =>
  text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/،/g, ',')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// The Arabic block's letters, marks and digits, without its punctuation (؟ ؛ ٪ ۔ ...), so a name ends at a
// question mark the way it ends at a space.
const LETTER = '\\u0610-\\u061A\\u0620-\\u0669\\u066E-\\u06D3\\u06D5-\\u06DC\\u06DF-\\u06E8\\u06EA-\\u06FC\\u06FFa-z0-9';
// An Area's name is data: a bracket or a dot in it matches itself.
const escape = (form: string) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// One of `forms` as a word: an Arabic prefix (و ف ب ل ال لل بال وال) may lead it, no letter may follow.
const words = (...forms: string[]) =>
  new RegExp(`(?:^|[^${LETTER}])(?:و|ف|ب|ل|ال|لل|بال|وال|فال)?(?:${forms.map((form) => escape(normalize(form))).join('|')})(?![${LETTER}])`);
// A phrase anywhere, as written.
const phrase = (...forms: string[]) => new RegExp(forms.map(normalize).join('|'));

const REQUEST_START = words(
  'مطلوب', 'مطلوبه', 'عايز', 'عايزه', 'عاوز', 'عاوزه', 'عايزين', 'محتاج', 'محتاجه', 'محتاجين', 'ابحث', 'بدور', 'بندور', 'نفسي', 'اريد', 'دوروا',
);
const REQUEST_ANY = phrase('حد عنده', 'حد معاه', 'مين عنده', 'حد يعرف', 'ممكن حد', 'لو حد', 'يا جماعه عايز', 'محتاج ضروري', 'مطلوب ضروري');
const OFFER = phrase('للبيع', 'للايجار', 'للبيع او', 'متاح', 'متاحه', 'تمليك', 'لقطه', 'بسعر مغري', 'فرصه', 'معروض', 'ايجار قديم للبيع', 'استلام فوري');
const BROKER = phrase(
  'لدينا', 'جميع المساحات', 'كل المساحات', 'جميع الانواع', 'مكتب', 'عموله', 'متوفر', 'يتوفر', 'تشكيله', 'وحدات', 'خدمات عقاريه', 'للتسويق العقاري', 'نوفر لك', 'نوفرلك', 'عروض كتير', 'شقق ومحلات', 'تواصل معنا', 'للحجز والاستفسار',
);
// An owner saying no brokers is not a broker; someone who wants to sell or let is offering, not asking.
const OWNER = phrase('بدون عموله', 'من غير عموله', 'بدون وسيط', 'من غير وسيط', 'بدون سماسره', 'من غير سماسره', 'ممنوع السماسره', 'السماسره يمتنعون', 'من المالك');
const SELLING = phrase('ابيع', 'هبيع', 'نبيع', 'اجر شقتي', 'اجر الشقه', 'اجر بيتي');
const WANTS_BROKER = phrase('رقم سمسار', 'رقم مكتب', 'نمره سمسار', 'نمره مكتب', 'يعرف سمسار', 'يعرف مكتب', 'عايز سمسار', 'محتاج سمسار', 'سمسار شاطر', 'سمسار كويس', 'مكتب عقارات كويس', 'مكتب كويس');

// Each property type and the words that name it. A plain ارض is either kind of land.
const TYPE_WORDS: readonly (readonly [RegExp, readonly PropertyType[]])[] = [
  [words('شقه', 'شقق', 'شقتين', 'شقتي', 'شقتنا', 'روف', 'دوبلكس', 'استوديو', 'ستوديو'), ['APARTMENT']],
  [words('بيت', 'بيتي', 'بيوت', 'منزل', 'فيلا', 'بيت ريفي'), ['HOUSE']],
  [phrase('ارض مباني', 'ارض مباني', 'ارض بناء', 'ارض للبناء', 'ارض سكني', 'ارض كردون', 'داخل الكردون'), ['BUILDING_LAND']],
  [phrase('ارض زراعيه', 'ارض زراعه', 'فدان', 'افدنه', 'قيراط زراعي', 'زراعي'), ['AGRICULTURAL_LAND']],
  [words('محل', 'محلات', 'دكان', 'مخزن'), ['SHOP']],
  [words('عماره', 'عمارات', 'برج'), ['BUILDING']],
  [words('مصنع', 'ورشه'), ['FACTORY']],
];
const LAND = words('ارض', 'اراضي', 'قطعه ارض', 'حته ارض');

const RENT = phrase('للايجار', 'ايجار', 'مفروش', 'في الشهر', 'بالشهر', 'شهري', 'ايجار قديم');
const CASH = phrase('كاش', 'نقدي', 'نقدا', 'كاش فوري');
const INSTALLMENTS = phrase('تقسيط', 'اقساط', 'قسط', 'مقدم', 'بالتقسيط');

export const propertyTypes = (text: string): PropertyType[] => {
  const found = new Set<PropertyType>(TYPE_WORDS.flatMap(([pattern, types]) => (pattern.test(text) ? types : [])));
  if (!found.has('BUILDING_LAND') && !found.has('AGRICULTURAL_LAND') && LAND.test(text)) {
    found.add('BUILDING_LAND');
    found.add('AGRICULTURAL_LAND');
  }
  return [...found];
};

// --- Money ---------------------------------------------------------------------------------------------------

const NUMBER = '(\\d+(?:[.,]\\d+)*)';
const toNumber = (digits: string) => {
  // 1,500,000 and 1.500.000 are thousands; 1.5 and 2,5 are a fraction.
  if (/^\d{1,3}([.,]\d{3})+$/.test(digits)) return Number(digits.replace(/[.,]/g, ''));
  return Number(digits.replace(',', '.'));
};
// ونص, و نص, وربع after an amount adds half or a quarter of its unit; و200 الف adds those thousands.
const AND = `(?:\\s*و\\s*(نص|ربع|\\d+(?:[.,]\\d+)?)(?:\\s*(الف)(?![${LETTER}]))?)?`;
const MILLION = new RegExp(`(?:${NUMBER}\\s*)?(مليونين|ملايين|مليون|م(?![${LETTER}]))${AND}`, 'g');
const THOUSAND = new RegExp(`${NUMBER}\\s*(?:الف|الاف|ك)(?![${LETTER}])`, 'g');
// A bare number counts as money only next to a money word: after بسعر, ميزانيه, حدود, لحد, or before ج, جنيه, في الشهر.
const BARE = new RegExp(
  `(?:(?:سعر|بسعر|ميزانيه|ميزانيتي|حدود|لحد|حوالي|اقصي|كاش)\\s*:?\\s*${NUMBER}(?!\\s*(?:متر|م2|قيراط|فدان|دور|م(?![${LETTER}]))))|(?:${NUMBER}\\s*(?:ج(?![${LETTER}])|جنيه|في الشهر|بالشهر|شهري))`,
  'g',
);

type Found = { value: number; at: number };

const millions = (text: string): Found[] =>
  [...text.matchAll(MILLION)].flatMap((m) => {
    const [, digits, unit, extra, extraUnit] = m;
    // "150م" is meters, "5م" millions: a figure of 100 or more before a bare م is a size.
    if (unit === 'م' && (!digits || toNumber(digits) >= 100)) return [];
    const before = text.slice(Math.max(0, (m.index ?? 0) - 4), m.index ?? 0);
    const base = unit === 'مليونين' ? 2 : digits ? toNumber(digits) : /نص\s$/.test(before) ? 0.5 : /ربع\s$/.test(before) ? 0.25 : 1;
    const add = !extra ? 0 : extra === 'نص' ? 0.5 : extra === 'ربع' ? 0.25 : extraUnit ? toNumber(extra) / 1000 : toNumber(extra) < 10 ? toNumber(extra) / 10 : toNumber(extra) / 1000;
    return [{ value: Math.round((base + add) * 1_000_000), at: m.index ?? 0 }];
  });

const thousands = (text: string): Found[] => [...text.matchAll(THOUSAND)].map((m) => ({ value: toNumber(m[1]) * 1000, at: m.index ?? 0 }));

const bare = (text: string): Found[] =>
  [...text.matchAll(BARE)].flatMap((m) => {
    const value = toNumber(m[1] ?? m[2]);
    return value >= 500 ? [{ value, at: m.index ?? 0 }] : [];
  });

// Budget from the post: "من 2 ل 3 مليون" is a range, one amount is the most they pay. Phone numbers never count:
// they are digits with no money word.
export const budget = (raw: string): { budgetMin: number | null; budgetMax: number | null } => {
  const text = normalize(raw);
  const found = [...millions(text), ...thousands(text), ...bare(text)]
    .sort((a, b) => a.at - b.at)
    .filter((f, i, all) => i === 0 || f.at !== all[i - 1].at);
  if (!found.length) return { budgetMin: null, budgetMax: null };
  // "من 2 ل 3 مليون": the first figure has no unit of its own and takes the second's.
  const range = text.match(new RegExp(`من\\s*${NUMBER}\\s*(?:ل|الي|لحد|-)\\s*${NUMBER}\\s*(مليون|الف)`));
  if (range) {
    const unit = range[3] === 'مليون' ? 1_000_000 : 1000;
    return { budgetMin: toNumber(range[1]) * unit, budgetMax: toNumber(range[2]) * unit };
  }
  if (found.length >= 2 && /(^|\s)من\s/.test(text.slice(Math.max(0, found[0].at - 6), found[0].at + 2))) {
    return { budgetMin: found[0].value, budgetMax: found[found.length - 1].value };
  }
  return { budgetMin: null, budgetMax: Math.max(...found.map((f) => f.value)) };
};

// Size in m²: "150 متر", "150م", "4 قيراط", "فدان".
export const size = (raw: string): number | null => {
  const text = normalize(raw);
  const meters = text.match(new RegExp(`${NUMBER}\\s*(?:متر|م2|م²|m)(?![a-z])`)) ?? text.match(new RegExp(`${NUMBER}\\s*م(?![${LETTER}])`));
  if (meters && toNumber(meters[1]) >= 30) return toNumber(meters[1]);
  const qirat = text.match(new RegExp(`${NUMBER}\\s*قيراط`));
  if (qirat) return Math.round(toNumber(qirat[1]) * QIRAT_M2);
  const feddan = text.match(new RegExp(`${NUMBER}?\\s*(?:فدان|افدنه)`));
  if (feddan) return Math.round((feddan[1] ? toNumber(feddan[1]) : 1) * FEDDAN_M2);
  return null;
};

// --- Areas ---------------------------------------------------------------------------------------------------

// The ways a post names an area: its full name and the part before " - " ("وسط البلد - دسوق" is also
// "وسط البلد"), without a bracketed note such as (عينة).
const areaKeys = (name: string) => {
  const plain = normalize(name.replace(/\([^)]*\)/g, ''));
  return [...new Set([plain, plain.split(' - ')[0].trim()])].filter((key) => key.length >= 3);
};

export const areasIn = (raw: string, areaNames: readonly string[]): string[] => {
  const text = normalize(raw);
  return areaNames.filter((name) => areaKeys(name).some((key) => words(key).test(text)));
};

// --- Labels --------------------------------------------------------------------------------------------------

const paymentMode = (text: string): PaymentMode => {
  const cash = CASH.test(text);
  const installments = INSTALLMENTS.test(text);
  return cash === installments ? 'EITHER' : cash ? 'CASH' : 'INSTALLMENTS';
};

export const labelOf = (raw: string): { label: PostLabel; wantsBroker: boolean } => {
  const text = normalize(raw);
  const head = text.slice(0, 40);
  const wantsBroker = WANTS_BROKER.test(text);
  const hasProperty = propertyTypes(text).length > 0;
  const selling = SELLING.test(text);
  const asksFirst = !selling && (REQUEST_START.test(head) || REQUEST_ANY.test(head));
  const asks = asksFirst || (!selling && (REQUEST_START.test(text) || REQUEST_ANY.test(text)));
  const offers = selling || OFFER.test(text);
  const broker = !OWNER.test(text) && BROKER.test(text);

  if (wantsBroker && asks) return { label: 'REQUEST', wantsBroker };
  // Opening with a request wins over a broker word further on ("حد يعرف مكتب" is still someone looking).
  if (asksFirst && hasProperty) return { label: 'REQUEST', wantsBroker };
  if (broker && (offers || hasProperty)) return { label: 'BROKER', wantsBroker: false };
  if (offers && hasProperty) return { label: 'LISTING', wantsBroker: false };
  if (asks && hasProperty) return { label: 'REQUEST', wantsBroker };
  return { label: 'NOISE', wantsBroker: false };
};

export const wishOf = (raw: string, areaNames: readonly string[]): WishFields | null => {
  const text = normalize(raw);
  const types = propertyTypes(text);
  const areas = areasIn(text, areaNames);
  const found = budget(text);
  const money = budgetRange(found.budgetMin, found.budgetMax);
  // A post that only asks for a broker's number names nothing to look for.
  if (!types.length && !areas.length && money.budgetMax === null) return null;
  return {
    dealType: RENT.test(text) ? 'RENT' : 'SALE',
    propertyTypes: types,
    areaNames: areas,
    ...money,
    paymentMode: paymentMode(text),
    sizeM2: size(text),
  };
};

export const dealTypeOf = (raw: string): 'SALE' | 'RENT' => (RENT.test(normalize(raw)) ? 'RENT' : 'SALE');

// A figure right after one of these is a down payment or an instalment, never the asking price.
const PAYMENT_PART = /(?:مقدم|قسط|اقساط|تقسيط)[^0-9]{0,8}$/;
const PER_M2 = phrase('سعر المتر', 'المتر ب', 'للمتر', 'المتر الواحد');
const PER_QIRAT = phrase('سعر القيراط', 'القيراط ب', 'للقيراط', 'القيراط الواحد');

// "سعر المتر 8000", "المتر ب 8000": a figure right after a per-unit phrase, which the money words above miss.
const UNIT_PRICE = new RegExp(`(?:سعر المتر|المتر ب|المتر الواحد|سعر القيراط|القيراط ب|القيراط الواحد)\\s*:?\\s*(?:ب\\s*)?${NUMBER}`, 'g');
const unitPrices = (text: string): Found[] =>
  [...text.matchAll(UNIT_PRICE)].map((m) => ({ value: toNumber(m[1]), at: (m.index ?? 0) + m[0].length - m[1].length }));

// A figure is per metre or per qirat only when that phrase sits right next to it ("سعر المتر 8000", "8000 للمتر").
const unitOf = (text: string, f: Found): PriceUnit => {
  const before = text.slice(Math.max(0, f.at - 16), f.at);
  const after = text.slice(f.at, f.at + 30).replace(/^[\d.,]+\s*(?:الف|الاف|ك|جنيه|ج)?/, '').slice(0, 12);
  const near = (pattern: RegExp) => pattern.test(before) || pattern.test(after);
  return near(PER_M2) ? 'PER_M2' : near(PER_QIRAT) ? 'PER_QIRAT' : 'TOTAL';
};

// The asking price: the biggest whole price that is not a down payment or an instalment; with no whole price, the
// per-metre (then per-qirat) one. A post that gives both keeps the whole one, so a per-metre figure never
// multiplies a total.
const askingPrice = (text: string): { price: number | null; priceUnit: PriceUnit } => {
  const found = [...millions(text), ...thousands(text), ...bare(text), ...unitPrices(text)]
    .filter((f) => !PAYMENT_PART.test(text.slice(Math.max(0, f.at - 16), f.at)))
    .map((f) => ({ ...f, unit: unitOf(text, f) }));
  const priceUnit = (['TOTAL', 'PER_M2', 'PER_QIRAT'] as const).find((unit) => found.some((f) => f.unit === unit));
  if (!priceUnit) return { price: null, priceUnit: 'TOTAL' };
  return { price: budgetRange(null, Math.max(...found.filter((f) => f.unit === priceUnit).map((f) => f.value))).budgetMax, priceUnit };
};

export const offerOf = (raw: string, areaNames: readonly string[]): OfferFields => {
  const text = normalize(raw);
  const types = propertyTypes(text);
  const areas = areasIn(text, areaNames);
  return {
    dealType: dealTypeOf(text),
    propertyType: types.length === 1 ? types[0] : null,
    areaName: areas.length === 1 ? areas[0] : null,
    ...askingPrice(text),
    sizeM2: sizeOrNull(size(text)),
  };
};

export const sortByRules = (text: string, areaNames: readonly string[]): Sorted => {
  const { label, wantsBroker } = labelOf(text);
  return {
    label,
    wantsBroker,
    wish: label === 'REQUEST' ? wishOf(text, areaNames) : null,
    offer: label === 'LISTING' ? offerOf(text, areaNames) : null,
  };
};

export const rulesSorter = (areaNames: readonly string[]): Sorter => ({
  id: 'rules',
  sort: async (text) => sortByRules(text, areaNames),
});
