import { PROPERTY_TYPES } from 'src/fields/property-types';
import { uid } from 'src/ids';
import { median } from 'src/jobs/market';

// The monthly market note (#111, B11 slice 5): what buyers ask us for and what a metre sells for, drafted from
// our own records as a text post. The job runs on the 1st; Mohamed edits the draft on اليوم and publishes it.
// Pure: the job reads rows, these build the note.

const MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const TYPE_LABEL: Record<string, string> = Object.fromEntries(PROPERTY_TYPES.map(([key, label]) => [key, label]));

export const TOP_AREAS = 5;
// An area's price range needs this many prices, so one odd sighting is never published as "the market".
export const MIN_PRICES = 3;

// An open (ACTIVE) wish: its deal type, its types (empty means any) and the areas it names.
export type NoteWish = { dealType: 'SALE' | 'RENT'; propertyTypes: readonly string[]; areaIds: readonly string[] };
// One sale price per m² in an area, from a sighting or a deal in the rollup's window.
export type NotePrice = { areaId: string; perM2: number };

export type MarketNote = {
  monthKey: string;
  title: string;
  wishes: { sale: number; rent: number };
  areas: { name: string; count: number }[];
  types: { label: string; count: number }[];
  prices: { name: string; low: number; median: number; high: number }[];
};

// One draft per month, so a rerun (or a retry) of the job never makes a second post.
export const marketNotePostId = (monthKey: string) => uid(`post.marketNote.${monthKey}`);

export const monthTitle = (monthKey: string) => {
  const [year, month] = monthKey.split('-').map(Number);
  return `نوت السوق · ${MONTH_NAMES[month - 1]} ${year}`;
};

// Biggest count first; ties by name, so a rerun writes the same text.
const ranked = <K extends string>(counts: Map<string, number>, key: K) =>
  [...counts.entries()]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([name, count]) => ({ [key]: name, count }) as Record<K, string> & { count: number });

// The value at a fraction of the sorted list, interpolated.
const quantile = (sorted: readonly number[], q: number) => {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
};

// Null when there is nothing to say: no open wish and no area with enough prices.
export const planMarketNote = ({
  monthKey,
  wishes,
  prices,
  areaNames,
}: {
  monthKey: string;
  wishes: readonly NoteWish[];
  prices: readonly NotePrice[];
  areaNames: ReadonlyMap<string, string>;
}): MarketNote | null => {
  const areaCounts = new Map<string, number>();
  const typeCounts = new Map<string, number>();
  for (const wish of wishes) {
    // A wish naming one area twice still counts once for it.
    for (const areaId of new Set(wish.areaIds)) {
      const name = areaNames.get(areaId)?.trim();
      if (name) areaCounts.set(name, (areaCounts.get(name) ?? 0) + 1);
    }
    for (const type of new Set(wish.propertyTypes)) {
      const label = TYPE_LABEL[type];
      if (label) typeCounts.set(label, (typeCounts.get(label) ?? 0) + 1);
    }
  }

  const byArea = new Map<string, number[]>();
  for (const { areaId, perM2 } of prices) {
    if (!(perM2 > 0) || !areaNames.get(areaId)?.trim()) continue;
    byArea.set(areaId, [...(byArea.get(areaId) ?? []), perM2]);
  }
  const priceRows = [...byArea.entries()]
    .filter(([, values]) => values.length >= MIN_PRICES)
    .map(([areaId, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      // The middle half once there are four prices, so one far-off price does not stretch the range.
      const wide = sorted.length < 4;
      return {
        name: areaNames.get(areaId)!.trim(),
        low: wide ? sorted[0] : quantile(sorted, 0.25),
        median: median(sorted)!,
        high: wide ? sorted[sorted.length - 1] : quantile(sorted, 0.75),
        count: sorted.length,
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, TOP_AREAS)
    .map(({ count: _count, ...row }) => row);

  if (wishes.length === 0 && priceRows.length === 0) return null;
  return {
    monthKey,
    title: monthTitle(monthKey),
    wishes: { sale: wishes.filter((w) => w.dealType === 'SALE').length, rent: wishes.filter((w) => w.dealType === 'RENT').length },
    areas: ranked(areaCounts, 'name').slice(0, TOP_AREAS),
    types: ranked(typeCounts, 'label'),
    prices: priceRows,
  };
};

// 18,400 → "18.4 ألف"; under a thousand stays in pounds.
export const thousands = (pounds: number) => {
  if (pounds < 1000) return `${Math.round(pounds)} جنيه`;
  const value = Math.round(pounds / 100) / 10;
  return `${value.toLocaleString('en-US')} ألف`;
};

// Arabic counts: طلب واحد, طلبين, 3 طلبات (to 10), 11 طلب.
export const requests = (count: number) =>
  count === 1 ? 'طلب واحد' : count === 2 ? 'طلبين' : `${count} ${count <= 10 ? 'طلبات' : 'طلب'}`;

// The post's Arabic text. Only counts, area names and price ranges: no person, phone or listing.
export const marketNoteCaption = (note: MarketNote): string => {
  const total = note.wishes.sale + note.wishes.rent;
  const parts = [`📊 ${note.title}`, `من الطلبات والأسعار اللي عندنا في المكتب.`];
  if (total > 0) {
    const split = [note.wishes.sale && `${note.wishes.sale} شراء`, note.wishes.rent && `${note.wishes.rent} إيجار`].filter(Boolean).join(' و');
    parts.push(`عندنا دلوقتي ${requests(total)} شغالة (${split}).`);
  }
  if (note.areas.length) {
    parts.push(['🔎 أكتر مناطق الناس بتدور فيها:', ...note.areas.map((a, i) => `${i + 1}. ${a.name} (${requests(a.count)})`)].join('\n'));
  }
  if (note.types.length) {
    parts.push(`🏠 أكتر حاجة مطلوبة: ${note.types.map((t) => `${t.label} (${t.count})`).join(' · ')}`);
  }
  if (note.prices.length) {
    parts.push(
      [
        '💰 سعر المتر للبيع في آخر ٦ شهور:',
        ...note.prices.map((p) => `• ${p.name}: من ${thousands(p.low)} لـ ${thousands(p.high)} (في النص ${thousands(p.median)})`),
      ].join('\n'),
    );
  }
  parts.push('📩 عايز تبيع أو تشتري في المناطق دي؟ ابعتلنا على الخاص');
  return parts.join('\n\n');
};
