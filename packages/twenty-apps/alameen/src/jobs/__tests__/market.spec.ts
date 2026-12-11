import { describe, expect, it } from 'vitest';

import { type DealSaleRow, median, normalizePerM2, planRollup, type SightingRow } from 'src/jobs/market';

describe('normalizePerM2', () => {
  it('divides a total price by the size', () => {
    expect(normalizePerM2(3_000_000, 'TOTAL', 150)).toBe(20_000);
  });
  it('keeps a per-m² price as is, with or without a size', () => {
    expect(normalizePerM2(21_000, 'PER_M2', null)).toBe(21_000);
  });
  it('divides a per-qirat price by 175 m²', () => {
    expect(normalizePerM2(3_500_000, 'PER_QIRAT', null)).toBe(20_000);
  });
  it('has no value for a total price without a usable size', () => {
    expect(normalizePerM2(3_000_000, 'TOTAL', null)).toBeNull();
    expect(normalizePerM2(3_000_000, 'TOTAL', 0)).toBeNull();
  });
});

describe('median', () => {
  it('is the middle value of an odd count, in any order', () => {
    expect(median([30, 10, 20])).toBe(20);
  });
  it('is the mean of the two middle values of an even count', () => {
    expect(median([20_000, 3_500_000 / 150])).toBeCloseTo(21_666.67, 2);
  });
  it('has no value for no values', () => {
    expect(median([])).toBeNull();
  });
});

const sale = (price: number, unit: SightingRow['unit'], areaId: string | null = 'a', sizeM2: number | null = 100): SightingRow => ({
  dealType: 'SALE',
  source: 'FACEBOOK_GROUP',
  propertyId: null,
  price,
  unit,
  areaId,
  sizeM2,
});

describe('planRollup', () => {
  const properties = [{ id: 'p', areaId: 'a', sizeM2: 150, estimate: null }];

  it('takes the area median of sale prices per m², then the estimate and the asking gap from it', () => {
    const plan = planRollup({
      sightings: [sale(3_000_000, 'TOTAL', 'a', 150), sale(3_500_000, 'TOTAL', 'a', 150)],
      areas: [{ id: 'a', median: null }],
      properties,
      listings: [{ id: 'l', dealType: 'SALE', propertyId: 'p', asking: 3_600_000, gap: null }],
    });

    expect(plan.areas).toEqual([{ id: 'a', value: 21_667 }]);
    expect(plan.properties).toEqual([{ id: 'p', value: 3_250_050 }]);
    expect(plan.listings).toEqual([{ id: 'l', value: 10.8 }]);
  });

  it('never counts rent: rent sightings leave the median alone and rent listings get no gap', () => {
    const plan = planRollup({
      sightings: [sale(2_000_000, 'TOTAL'), { ...sale(9_000_000, 'TOTAL'), dealType: 'RENT' }, sale(20_000, 'PER_M2')],
      areas: [{ id: 'a', median: null }],
      properties,
      listings: [{ id: 'l', dealType: 'RENT', propertyId: 'p', asking: 5_000, gap: 12 }],
    });

    expect(plan.areas).toEqual([{ id: 'a', value: 20_000 }]);
    expect(plan.listings).toEqual([{ id: 'l', value: null }]);
  });

  it('skips and counts sightings with no area, no size for a total, or no EGP price', () => {
    const plan = planRollup({
      sightings: [sale(1_000_000, 'TOTAL', null), sale(1_000_000, 'TOTAL', 'a', null), { ...sale(0, 'PER_M2'), price: null }, sale(20_000, 'PER_M2')],
      areas: [{ id: 'a', median: null }],
      properties: [],
      listings: [],
    });

    expect(plan.skippedSightings).toBe(3);
    expect(plan.areas).toEqual([{ id: 'a', value: 20_000 }]);
  });

  it('counts a price of 0 or less as no price: it is skipped, and a listing asking 0 gets no gap', () => {
    const plan = planRollup({
      sightings: [sale(0, 'TOTAL', 'a', 150), sale(-5, 'PER_M2'), sale(20_000, 'PER_M2')],
      areas: [{ id: 'a', median: null }],
      properties: [{ id: 'p', areaId: 'a', sizeM2: 100, estimate: null }],
      listings: [{ id: 'l', dealType: 'SALE', propertyId: 'p', asking: 0, gap: null }],
    });

    expect(plan.skippedSightings).toBe(2);
    expect(plan.areas).toEqual([{ id: 'a', value: 20_000 }]);
    expect(plan.listings).toEqual([]);
  });

  it('stores a fractional gap that reads back as the same value, so the next run writes nothing', () => {
    const input = {
      sightings: [sale(20_000, 'PER_M2')],
      areas: [{ id: 'a', median: 20_000 }],
      properties: [{ id: 'p', areaId: 'a', sizeM2: 100, estimate: 2_000_000 }],
    };
    const first = planRollup({ ...input, listings: [{ id: 'l', dealType: 'SALE', propertyId: 'p', asking: 2_246_000, gap: null }] });

    expect(first.listings).toEqual([{ id: 'l', value: 12.3 }]);
    // What the store hands back: the number, parsed from its JSON text.
    const stored = JSON.parse(JSON.stringify(first.listings[0].value));
    expect(planRollup({ ...input, listings: [{ id: 'l', dealType: 'SALE', propertyId: 'p', asking: 2_246_000, gap: stored }] }).listings).toEqual([]);
  });

  it('returns no change when every stored value already matches', () => {
    const plan = planRollup({
      sightings: [sale(3_000_000, 'TOTAL', 'a', 150), sale(3_500_000, 'TOTAL', 'a', 150)],
      areas: [{ id: 'a', median: 21_667 }],
      properties: [{ id: 'p', areaId: 'a', sizeM2: 150, estimate: 3_250_050 }],
      listings: [{ id: 'l', dealType: 'SALE', propertyId: 'p', asking: 3_600_000, gap: 10.8 }],
    });

    expect(plan).toEqual({ areas: [], properties: [], listings: [], skippedSightings: 0 });
  });

  it('clears what can no longer be computed: an area with no sightings, a property with no size', () => {
    const plan = planRollup({
      sightings: [],
      areas: [{ id: 'a', median: 21_667 }],
      properties: [{ id: 'p', areaId: 'a', sizeM2: null, estimate: 3_250_050 }],
      listings: [{ id: 'l', dealType: 'SALE', propertyId: 'p', asking: 3_600_000, gap: 10.8 }],
    });

    expect(plan.areas).toEqual([{ id: 'a', value: null }]);
    expect(plan.properties).toEqual([{ id: 'p', value: null }]);
    expect(plan.listings).toEqual([{ id: 'l', value: null }]);
  });

  describe('with our deals', () => {
    const deal = (over: Partial<DealSaleRow> = {}): DealSaleRow => ({
      dealType: 'SALE',
      fellThrough: false,
      propertyId: 'p',
      price: 3_000_000,
      areaId: 'a',
      sizeM2: 100,
      ...over,
    });
    const ourDealPost = { ...sale(3_000_000, 'TOTAL'), source: 'OUR_DEAL', propertyId: 'p' };
    const areaMedian = (input: { sightings: SightingRow[]; deals: DealSaleRow[] }) =>
      planRollup({ ...input, areas: [{ id: 'a', median: null }], properties: [], listings: [] }).areas;

    it('counts a closed sale per m² of its property', () => {
      expect(areaMedian({ sightings: [sale(10_000, 'PER_M2')], deals: [deal()] })).toEqual([{ id: 'a', value: 20_000 }]);
    });

    it('counts a sale once: the OUR_DEAL sighting of a property with a deal is dropped', () => {
      expect(areaMedian({ sightings: [sale(10_000, 'PER_M2'), ourDealPost], deals: [deal()] })).toEqual([{ id: 'a', value: 20_000 }]);
    });

    it('keeps the OUR_DEAL sighting when the property has no counted deal', () => {
      expect(areaMedian({ sightings: [ourDealPost], deals: [deal({ fellThrough: true })] })).toEqual([{ id: 'a', value: 30_000 }]);
    });

    it('never counts a deal that fell through, a rent, or one with no size or EGP price', () => {
      const deals = [deal({ fellThrough: true }), deal({ dealType: 'RENT' }), deal({ sizeM2: null }), deal({ price: null })];
      expect(areaMedian({ sightings: [], deals })).toEqual([]);
    });
  });
});
