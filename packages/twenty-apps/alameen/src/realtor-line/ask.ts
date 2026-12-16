// What a realtor asked on the line, read by phrase rules over Egyptian Arabic (B18, #90). Pure. The text can only
// pick one of the four read-only tools and its filters: areas come from the Area list, numbers are finite integers.
import { areasIn, budget, normalize, propertyTypes } from 'src/groups/rules';
import { type PropertyType } from 'src/groups/sort';

export type DealType = 'SALE' | 'RENT';
export type AreaRef = { id: string; name: string };

export type Ask =
  | {
      kind: 'listings';
      dealType: DealType | null;
      propertyTypes: PropertyType[];
      areaIds: string[];
      rooms: number | null;
      priceMin: number | null;
      priceMax: number | null;
    }
  | { kind: 'wishes'; dealType: DealType | null; propertyTypes: PropertyType[]; areaIds: string[] }
  | { kind: 'price'; street: string | null; areaIds: string[] }
  | { kind: 'mine' }
  | { kind: 'unknown' };

export type AskKind = Ask['kind'];

const has = (text: string, ...forms: string[]) => forms.some((form) => text.includes(normalize(form)));

const MINE = ['عروضي', 'شققي', 'اللي جبتها', 'اللي جبته', 'اللي جبتهم', 'اللي بعتها', 'اللي بعته', 'اللي بعتهم', 'بعتهالك', 'بعتهولك', 'بعتهالكم', 'حاجتي', 'بتوعي'];
const PRICE = ['سعر المتر', 'المتر بكام', 'المتر ب كام', 'متر بكام', 'سعر متر', 'المتر في', 'المتر كام', 'تمن المتر', 'ثمن المتر'];
const WISHES = ['طلب', 'طالب', 'طالبين', 'حد محتاج', 'مين عايز', 'حد عايز', 'حد بيدور', 'مين بيدور', 'مشتري', 'مشترين', 'زبون', 'زباين', 'عملاء'];
const LISTINGS = ['عندنا', 'فيه', 'متاح', 'عروض', 'معروض'];

const finite = (value: number | null, min: number, max: number) =>
  value !== null && Number.isFinite(value) && value >= min && value <= max ? Math.round(value) : null;

// "٣ أوض", "3 غرف", "اوضتين".
export const roomsIn = (text: string): number | null => {
  if (/(اوضتين|غرفتين|حجرتين)/.test(text)) return 2;
  const counted = text.match(/(\d{1,2})\s*(?:اوض|اوضه|غرف|غرفه|حجرات|حجر|حجره)(?![؀-ۿ])/);
  if (counted) return finite(Number(counted[1]), 1, 20);
  return /(اوضه|غرفه) واحده/.test(text) ? 1 : null;
};

// "تحت ٢ مليون" is at most, "فوق ٢ مليون" at least, "من ١ ل ٢ مليون" both.
const priceRange = (text: string): { priceMin: number | null; priceMax: number | null } => {
  const { budgetMin, budgetMax } = budget(text);
  const atLeast = budgetMin === null && /(فوق|اكتر من|اكثر من|ابتداء من)\s*\d/.test(text);
  const bound = (value: number | null) => finite(value, 1_000, 10_000_000_000);
  return atLeast ? { priceMin: bound(budgetMax), priceMax: null } : { priceMin: bound(budgetMin), priceMax: bound(budgetMax) };
};

// The words after شارع, up to a question mark or a word that ends the name.
export const streetIn = (text: string): string | null => {
  const after = text.match(/شارع\s+([^?؟,.!\n]+)/)?.[1];
  if (!after) return null;
  const words: string[] = [];
  for (const word of after.trim().split(' ')) {
    if (['في', 'بكام', 'كام', 'دلوقتي', 'ب', 'يا'].includes(word) || words.length === 3) break;
    words.push(word);
  }
  return words.length ? words.join(' ') : null;
};

export const parseQuestion = (raw: string, areas: readonly AreaRef[]): Ask => {
  // Arabic punctuation sits in the Arabic letter block, so a name right before ؟ would not end as a word.
  const text = normalize(raw.slice(0, 1000).replace(/[؟?!]/g, ' '));
  const names = new Set(areasIn(text, areas.map((area) => area.name)));
  const areaIds = areas.filter((area) => names.has(area.name)).map((area) => area.id);
  const dealType: DealType | null = has(text, 'ايجار', 'مفروش') ? 'RENT' : has(text, 'بيع', 'تمليك') ? 'SALE' : null;
  const types = propertyTypes(text);

  if (has(text, ...MINE)) return { kind: 'mine' };
  if (has(text, ...PRICE)) return { kind: 'price', street: streetIn(text), areaIds };
  if (has(text, ...WISHES)) return { kind: 'wishes', dealType, propertyTypes: types, areaIds };
  const rooms = roomsIn(text);
  const price = priceRange(text);
  // A property word alone ("أخبار الشقة؟") is no search: answering it with the cheapest flats would look like an answer.
  const asksListings = areaIds.length || rooms !== null || price.priceMax !== null || price.priceMin !== null || has(text, ...LISTINGS);
  if (asksListings) return { kind: 'listings', dealType, propertyTypes: types, areaIds, rooms, ...price };
  return { kind: 'unknown' };
};
