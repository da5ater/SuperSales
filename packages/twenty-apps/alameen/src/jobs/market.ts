// Area price per m² and what derives from it, as pure functions. The roll-up job reads rows, calls
// planRollup and writes only the changes it returns, so a second run with nothing new writes nothing.

export type PriceUnit = 'TOTAL' | 'PER_M2' | 'PER_QIRAT';
export type DealType = 'SALE' | 'RENT';

export const QIRAT_M2 = 175;
export const WINDOW_DAYS = 180;

// A sighting price as EGP per m²; null when a TOTAL price has no size to divide by.
export const normalizePerM2 = (
  price: number,
  unit: PriceUnit,
  sizeM2: number | null,
): number | null => {
  switch (unit) {
    case 'PER_M2':
      return price;
    case 'PER_QIRAT':
      return price / QIRAT_M2;
    case 'TOTAL':
      return sizeM2 && sizeM2 > 0 ? price / sizeM2 : null;
  }
};

export const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// Money is stored to the pound and the gap to a tenth of a point, so a value read back compares equal.
const pounds = (value: number | null) => (value === null ? null : Math.round(value));
const tenths = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);

// Prices arrive already in EGP or as null: a price in another currency is read as null.
export type SightingRow = {
  dealType: DealType;
  price: number | null;
  unit: PriceUnit;
  areaId: string | null;
  sizeM2: number | null;
};
export type AreaRow = { id: string; median: number | null };
export type PropertyRow = { id: string; areaId: string | null; sizeM2: number | null; estimate: number | null };
export type ListingRow = { id: string; dealType: DealType; propertyId: string | null; asking: number | null; gap: number | null };

export type Change = { id: string; value: number | null };
export type RollupPlan = { areas: Change[]; properties: Change[]; listings: Change[]; skippedSightings: number };

// Sightings must be the window's (seenAt within WINDOW_DAYS); rent never counts.
export const planRollup = ({
  sightings,
  areas,
  properties,
  listings,
}: {
  sightings: readonly SightingRow[];
  areas: readonly AreaRow[];
  properties: readonly PropertyRow[];
  listings: readonly ListingRow[];
}): RollupPlan => {
  const perArea = new Map<string, number[]>();
  let skippedSightings = 0;

  for (const s of sightings) {
    if (s.dealType !== 'SALE') continue;
    // A price of 0 or less is a placeholder, not a price.
    const perM2 = s.price === null || s.price <= 0 ? null : normalizePerM2(s.price, s.unit, s.sizeM2);
    if (perM2 === null || s.areaId === null) {
      skippedSightings++;
      continue;
    }
    perArea.set(s.areaId, [...(perArea.get(s.areaId) ?? []), perM2]);
  }

  const medianByArea = new Map(areas.map((a) => [a.id, pounds(median(perArea.get(a.id) ?? []))]));
  const estimateByProperty = new Map(
    properties.map((p) => {
      const areaMedian = p.areaId === null ? null : (medianByArea.get(p.areaId) ?? null);
      return [p.id, areaMedian === null || !p.sizeM2 ? null : pounds(areaMedian * p.sizeM2)];
    }),
  );
  const gap = (l: ListingRow) => {
    const estimate = l.propertyId === null ? null : (estimateByProperty.get(l.propertyId) ?? null);
    if (l.dealType !== 'SALE' || l.asking === null || l.asking <= 0 || !estimate) return null;
    return tenths(((l.asking - estimate) / estimate) * 100);
  };

  const changed = <T extends { id: string }>(rows: readonly T[], current: (row: T) => number | null, next: (row: T) => number | null) =>
    rows.flatMap((row) => (current(row) === next(row) ? [] : [{ id: row.id, value: next(row) }]));

  return {
    areas: changed(areas, (a) => a.median, (a) => medianByArea.get(a.id) ?? null),
    properties: changed(properties, (p) => p.estimate, (p) => estimateByProperty.get(p.id) ?? null),
    listings: changed(listings, (l) => l.gap, gap),
    skippedSightings,
  };
};
