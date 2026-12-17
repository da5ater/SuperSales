import { describe, expect, it } from 'vitest';

import { marketNoteCaption, marketNotePostId, monthTitle, planMarketNote, requests, thousands, type NoteWish } from 'src/jobs/market-note';

const AREAS = new Map([
  ['army', 'شارع الجيش'],
  ['station', 'المحطة'],
  ['sea', 'البحر'],
  ['nameless', '  '],
]);

const wish = (areaIds: string[], propertyTypes: string[] = ['APARTMENT'], dealType: NoteWish['dealType'] = 'SALE'): NoteWish => ({ dealType, propertyTypes, areaIds });
const prices = (areaId: string, ...values: number[]) => values.map((perM2) => ({ areaId, perM2 }));

describe('planMarketNote', () => {
  it('ranks areas and types by how many open wishes ask for them, ties by name', () => {
    const note = planMarketNote({
      monthKey: '2026-12',
      wishes: [
        wish(['army', 'station']),
        wish(['army', 'army'], ['APARTMENT', 'SHOP']),
        wish(['sea'], [], 'RENT'),
        wish(['station', 'nameless', 'unknown'], ['BUILDING_LAND']),
      ],
      prices: [],
      areaNames: AREAS,
    })!;
    expect(note.wishes).toEqual({ sale: 3, rent: 1 });
    // A wish naming an area twice counts once; an area with no name or not found is left out.
    expect(note.areas).toEqual([
      { name: 'المحطة', count: 2 },
      { name: 'شارع الجيش', count: 2 },
      { name: 'البحر', count: 1 },
    ]);
    // An empty type list means any type and counts for none.
    expect(note.types).toEqual([
      { label: 'شقة', count: 2 },
      { label: 'أرض مباني', count: 1 },
      { label: 'محل', count: 1 },
    ]);
    expect(note.title).toBe('نوت السوق · ديسمبر 2026');
  });

  it('gives a price range only for areas with three prices or more, the middle half from four', () => {
    const note = planMarketNote({
      monthKey: '2026-12',
      wishes: [],
      prices: [...prices('army', 10_000, 20_000, 30_000, 100_000), ...prices('station', 12_000, 15_000, 18_000), ...prices('sea', 50_000, 60_000), ...prices('nameless', 1, 2, 3)],
      areaNames: AREAS,
    })!;
    expect(note.prices).toEqual([
      // 100,000 is far off: the middle half (17,500 to 47,500) keeps it from stretching the range.
      { name: 'شارع الجيش', low: 17_500, median: 25_000, high: 47_500 },
      { name: 'المحطة', low: 12_000, median: 15_000, high: 18_000 },
    ]);
  });

  it('keeps the five busiest areas', () => {
    const many = new Map(Array.from({ length: 7 }, (_, i) => [`a${i}`, `منطقة ${i}`]));
    const note = planMarketNote({
      monthKey: '2026-12',
      wishes: Array.from({ length: 7 }, (_, i) => Array.from({ length: i + 1 }, () => wish([`a${i}`]))).flat(),
      prices: Array.from({ length: 7 }, (_, i) => prices(`a${i}`, ...Array.from({ length: 3 + i }, () => 20_000))).flat(),
      areaNames: many,
    })!;
    expect(note.areas.map((a) => a.name)).toEqual(['منطقة 6', 'منطقة 5', 'منطقة 4', 'منطقة 3', 'منطقة 2']);
    expect(note.prices.map((p) => p.name)).toEqual(['منطقة 6', 'منطقة 5', 'منطقة 4', 'منطقة 3', 'منطقة 2']);
  });

  it('has nothing to say with no open wish and no area with enough prices', () => {
    expect(planMarketNote({ monthKey: '2026-12', wishes: [], prices: prices('army', 1, 2), areaNames: AREAS })).toBeNull();
  });
});

describe('marketNoteCaption', () => {
  it('writes the note from counts, areas, types and ranges only', () => {
    const note = planMarketNote({
      monthKey: '2027-01',
      wishes: [wish(['army']), wish(['army']), wish(['station'], ['SHOP'], 'RENT')],
      prices: prices('army', 18_000, 20_000, 22_400),
      areaNames: AREAS,
    })!;
    expect(marketNoteCaption(note)).toBe(
      [
        '📊 نوت السوق · يناير 2027',
        'من الطلبات والأسعار اللي عندنا في المكتب.',
        'عندنا دلوقتي 3 طلبات شغالة (2 شراء و1 إيجار).',
        '🔎 أكتر مناطق الناس بتدور فيها:\n1. شارع الجيش (طلبين)\n2. المحطة (طلب واحد)',
        '🏠 أكتر حاجة مطلوبة: شقة (2) · محل (1)',
        '💰 سعر المتر للبيع في آخر ٦ شهور:\n• شارع الجيش: من 18 ألف لـ 22.4 ألف (في النص 20 ألف)',
        '📩 عايز تبيع أو تشتري في المناطق دي؟ ابعتلنا على الخاص',
      ].join('\n\n'),
    );
  });

  it('leaves out a section with nothing in it', () => {
    const note = planMarketNote({ monthKey: '2026-12', wishes: [], prices: prices('army', 18_000, 20_000, 22_000), areaNames: AREAS })!;
    const caption = marketNoteCaption(note);
    expect(caption).not.toContain('شغالة');
    expect(caption).not.toContain('🔎');
    expect(caption).toContain('شارع الجيش: من 18 ألف لـ 22 ألف');
  });
});

describe('helpers', () => {
  it('counts requests the Arabic way', () => {
    expect([1, 2, 3, 10, 11, 25].map(requests)).toEqual(['طلب واحد', 'طلبين', '3 طلبات', '10 طلبات', '11 طلب', '25 طلب']);
  });

  it('writes prices in thousands to one decimal', () => {
    expect([950, 18_000, 18_440, 1_250_000].map(thousands)).toEqual(['950 جنيه', '18 ألف', '18.4 ألف', '1,250 ألف']);
  });

  it('gives one post id per month and names the month in Arabic', () => {
    expect(marketNotePostId('2026-12')).toBe(marketNotePostId('2026-12'));
    expect(marketNotePostId('2026-12')).not.toBe(marketNotePostId('2027-01'));
    expect(monthTitle('2026-05')).toBe('نوت السوق · مايو 2026');
  });
});
