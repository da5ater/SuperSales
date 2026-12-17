// The facts of a flat a realtor texts to the line (B18 slice 2, #90), read by phrase rules over Egyptian Arabic.
// Pure. Each fact is set only when the text says it; a message that says nothing new gives {}.
import { areasIn, budget, normalize, propertyTypes, size } from 'src/groups/rules';
import { type PropertyType } from 'src/groups/sort';
import { asciiDigits, phoneKey } from 'src/jobs/phone';
import { type AreaRef, type DealType, roomsIn, streetIn } from 'src/realtor-line/ask';
import { FINISHINGS, LICENCE_STATUSES } from 'src/objects/property.object';

export type Finishing = (typeof FINISHINGS)[number][0];
export type LicenceStatus = (typeof LICENCE_STATUSES)[number][0];

export type DraftFacts = {
  dealType?: DealType;
  propertyType?: PropertyType;
  areaId?: string;
  street?: string;
  sizeM2?: number;
  rooms?: number;
  floor?: number;
  finishing?: Finishing;
  price?: number;
  ownerName?: string;
  // A phoneKey: +20 and the national number.
  ownerPhone?: string;
  papers?: LicenceStatus;
  // A WhatsApp location pin (slice 3); never asked for.
  latitude?: number;
  longitude?: number;
};
export type Fact = keyof DraftFacts;

// Arabic punctuation sits in the Arabic letter block, so it goes before any word-end check; dots stay (1.5 مليون).
const clean = (raw: string) => ` ${normalize(raw.slice(0, 1000).replace(/[؟?!،؛:\n]/g, ' '))} `;
const word = (text: string, ...forms: string[]) => forms.some((form) => text.includes(` ${normalize(form)} `));
const has = (text: string, ...forms: string[]) => forms.some((form) => text.includes(normalize(form)));

const ORDINALS = ['الاول', 'التاني', 'التالت', 'الرابع', 'الخامس', 'السادس', 'السابع', 'التامن', 'التاسع', 'العاشر'];
const ORDINAL_VARIANTS: Record<string, string> = { الثاني: 'التاني', الثالث: 'التالت', الثامن: 'التامن' };

// "الدور الرابع", "دور ٤", "الدور 4", "أرضي" (0).
export const floorIn = (text: string): number | null => {
  if (word(text, 'ارضي', 'الارضي', 'دور ارضي')) return 0;
  const numbered = text.match(/ (?:ال)?دور (\d{1,2}) /);
  if (numbered) return Number(numbered[1]);
  const ordinal = text.match(/ (?:ال)?دور (ال[^\s]+) /)?.[1];
  if (!ordinal) return null;
  const at = ORDINALS.indexOf(ORDINAL_VARIANTS[ordinal] ?? ordinal);
  return at === -1 ? null : at + 1;
};

// Longest phrase first: سوبر لوكس before لوكس, غير مرخص before مرخص.
const FINISHING_WORDS: readonly (readonly [Finishing, readonly string[]])[] = [
  ['SUPER_LUX', ['سوبر لوكس']],
  ['ULTRA_LUX', ['الترا لوكس', 'التر لوكس', 'الترا']],
  ['FIRST_OCCUPANT', ['اول ساكن', 'غير مجروحه', 'مش مجروحه']],
  ['KEY_READY', ['ع المفتاح', 'علي المفتاح', 'استلام مفتاح']],
  ['THREE_QUARTERS', ['تلت تربع', 'ثلاث ارباع', 'تلات تربع']],
  ['HALF', ['نص تشطيب', 'نصف تشطيب', 'نص تشطيبه']],
  ['ON_BRICK', ['علي الطوب', 'ع الطوب', 'طوب احمر']],
  ['LUX', ['لوكس', 'تشطيب كامل']],
];
const PAPER_WORDS: readonly (readonly [LicenceStatus, readonly string[]])[] = [
  ['NONE', ['بدون ترخيص', 'من غير ترخيص', 'مش مرخصه', 'مش مرخص', 'غير مرخصه', 'غير مرخص', 'مفيش رخصه']],
  ['REMOVAL_ORDER', ['ازاله']],
  ['INSIDE_LICENCE', ['داخل الرخصه', 'جوه الرخصه']],
  ['RECONCILED', ['متصالح', 'متصالح عليها', 'خالصه التصالح', 'عامله تصالح', 'عملت تصالح', 'تصالح']],
  ['URBAN_BOUNDARY', ['حيز عمراني', 'الحيز العمراني']],
  ['LICENSED', ['مرخصه', 'مرخص', 'برخصه', 'بترخيص', 'رخصه']],
];
const first = <K>(text: string, table: readonly (readonly [K, readonly string[]])[]) => table.find(([, forms]) => has(text, ...forms))?.[0];

// The first plausible phone in the text, as its key: "٠١٠ ٩٩٩٩ ٠٠٨٥", "+201099990085", "01099990085".
export const phoneIn = (raw: string): string | null => {
  // Runs of digit groups split only by a space or dash; a number right before the phone ("الدور 3 0109…") is its own
  // group, so each run is tried from every group on, longest first.
  for (const [run] of asciiDigits(raw).matchAll(/\+?\d+(?:[ -]\d+)*/g)) {
    const groups = run.split(/[ -]/);
    for (let from = 0; from < groups.length; from++) {
      for (let to = Math.min(groups.length, from + 5); to > from; to--) {
        const number = groups.slice(from, to).join('');
        // Under 10 digits is a price, a size or a floor, never a phone we can call.
        const key = number.replace(/\D/g, '').length >= 10 ? phoneKey({ number }) : null;
        if (key) return key;
      }
    }
  }
  return null;
};

const OWNER_WORDS = new Set(['المالك', 'والمالك', 'مالك', 'مالكها', 'صاحبها'].map(normalize));
const NAME_STOP = new Set(['رقمه', 'رقم', 'تليفونه', 'موبايله', 'نمرته', 'و', 'في', 'ورقمه', 'اسمه', 'هو', 'بتاعها', 'عايز', 'طالب'].map(normalize));

// Up to three words after المالك (or صاحبها), as typed: "المالك سامي تجربة ٠١٠…" is سامي تجربة.
export const ownerNameIn = (raw: string): string | null => {
  const tokens = raw.replace(/[؟?!،,:.\n]/g, ' ').split(/\s+/).filter(Boolean);
  const at = tokens.findIndex((token) => OWNER_WORDS.has(normalize(token)));
  if (at === -1) return null;
  const name: string[] = [];
  for (const token of tokens.slice(at + 1)) {
    const plain = normalize(token);
    if (name.length === 0 && ['اسمه', 'هو', 'الاستاذ', 'الحاج'].includes(plain)) continue;
    if (NAME_STOP.has(plain) || /[\d٠-٩۰-۹+]/.test(token) || name.length === 3) break;
    name.push(token);
  }
  return name.length ? name.join(' ') : null;
};

export const extractFacts = (raw: string, areas: readonly AreaRef[]): DraftFacts => {
  const text = clean(raw);
  const facts: DraftFacts = {};
  const dealType: DealType | null = has(text, 'ايجار', 'مفروش') ? 'RENT' : word(text, 'للبيع', 'بيع', 'البيع', 'تمليك') ? 'SALE' : null;
  if (dealType) facts.dealType = dealType;
  // A plain ارض names both kinds of land: the type is asked, not guessed.
  const types = propertyTypes(text);
  if (types.length === 1) facts.propertyType = types[0];
  const names = new Set(areasIn(text, areas.map((area) => area.name)));
  const matched = areas.filter((area) => names.has(area.name));
  if (matched.length === 1) facts.areaId = matched[0].id;
  const street = streetIn(text);
  if (street) facts.street = street;
  const meters = size(text);
  if (meters !== null && meters < 1_000_000) facts.sizeM2 = Math.round(meters);
  const rooms = roomsIn(text);
  if (rooms !== null) facts.rooms = rooms;
  const floor = floorIn(text);
  if (floor !== null) facts.floor = floor;
  const finishing = first(text, FINISHING_WORDS);
  if (finishing) facts.finishing = finishing;
  const papers = first(text, PAPER_WORDS);
  if (papers) facts.papers = papers;
  // A phone is never money: budget() only counts a figure next to a money word or unit.
  const price = budget(text).budgetMax;
  if (price !== null && price >= 1_000 && price <= 10_000_000_000) facts.price = Math.round(price);
  const ownerPhone = phoneIn(raw);
  if (ownerPhone) facts.ownerPhone = ownerPhone;
  const ownerName = ownerNameIn(raw);
  if (ownerName) facts.ownerName = ownerName.slice(0, 60);
  return facts;
};

// The facts a listing needs before its summary card, in the #44 checklist order (READINESS_ITEMS' text items),
// with the deal type after the property and the owner's phone last. Rooms and floor only where they mean something.
const ROOMED: readonly PropertyType[] = ['APARTMENT', 'HOUSE'];
const FLOORED: readonly PropertyType[] = ['APARTMENT', 'SHOP'];
const FINISHED: readonly PropertyType[] = ['APARTMENT', 'HOUSE', 'SHOP', 'BUILDING'];

export const missingFacts = (facts: DraftFacts): Fact[] => {
  const type = facts.propertyType;
  const needed: Fact[] = [
    'propertyType',
    'dealType',
    'areaId',
    'price',
    'sizeM2',
    ...(!type || ROOMED.includes(type) ? (['rooms'] as const) : []),
    ...(!type || FLOORED.includes(type) ? (['floor'] as const) : []),
    ...(!type || FINISHED.includes(type) ? (['finishing'] as const) : []),
    'papers',
    'ownerPhone',
  ];
  return needed.filter((fact) => facts[fact] === undefined);
};

// A lone value answering the question the line just asked ("كام أوضة؟" → "٣", "الدور الكام؟" → "الرابع"): it fills
// that fact only, so "1200" after "المساحة كام متر؟" is a size, never a price.
const LONE_NUMBER = /^(\d{1,12}(?:\.\d+)?)$/;
export const loneAnswer = (asked: Fact | undefined, raw: string): DraftFacts | null => {
  // A phone typed alone is the owner's, never a price.
  if (phoneIn(raw)) return null;
  const text = asciiDigits(normalize(raw.replace(/[؟?!،,؛:\n]/g, ' '))).trim();
  if (asked === 'floor') {
    if (['ارضي', 'الارضي'].includes(text)) return { floor: 0 };
    const at = ORDINALS.indexOf(ORDINAL_VARIANTS[text] ?? text);
    if (at !== -1) return { floor: at + 1 };
  }
  const value = Number(text.match(LONE_NUMBER)?.[1] ?? NaN);
  if (!Number.isFinite(value)) return null;
  if (asked === 'rooms' && Number.isInteger(value) && value >= 1 && value <= 20) return { rooms: value };
  if (asked === 'floor' && Number.isInteger(value) && value >= 0 && value <= 60) return { floor: value };
  if (asked === 'sizeM2' && value >= 10 && value < 1_000_000) return { sizeM2: Math.round(value) };
  if (asked === 'price' && value >= 1_000 && value <= 10_000_000_000) return { price: Math.round(value) };
  return null;
};

export type AskedFact = Exclude<Fact, 'street' | 'ownerName' | 'latitude' | 'longitude'>;
export const QUESTION: Record<AskedFact, string> = {
  propertyType: 'نوعها إيه؟ شقة، بيت، أرض مباني، أرض زراعية، محل، عمارة ولا مصنع؟',
  dealType: 'للبيع ولا للإيجار؟',
  areaId: 'في أنهي منطقة؟',
  price: 'السعر المطلوب كام؟',
  sizeM2: 'المساحة كام متر؟',
  rooms: 'كام أوضة؟',
  floor: 'في الدور الكام؟ (أرضي، الأول، التاني…)',
  finishing: 'التشطيب إيه؟ (على الطوب، نص تشطيب، لوكس، سوبر لوكس، ع المفتاح)',
  papers: 'الورق إيه؟ (مرخصة، متصالح عليها، حيز عمراني، بدون ترخيص)',
  ownerPhone: 'رقم المالك إيه؟',
};
