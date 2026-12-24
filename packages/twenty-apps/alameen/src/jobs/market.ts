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
type Evidence = { id: string; date: string; basis: string };
export type AreaInput = Evidence & {
  kind: 'deal' | 'sighting'; price: number | null; unit: PriceUnit; sizeM2: number | null; rate: number | null;
  excluded: 'duplicate' | 'invalid' | 'cancelled' | null;
};
export type SightingRow = {
  evidence?: Evidence;
  dealType: DealType;
  source: string;
  propertyId: string | null;
  price: number | null;
  unit: PriceUnit;
  areaId: string | null;
  sizeM2: number | null;
};
// A deal agreed in the window; its sold price is a TOTAL. The job passes every one, fallen through or not.
export type DealSaleRow = {
  evidence?: Evidence;
  dealType: DealType;
  fellThrough: boolean;
  propertyId: string | null;
  price: number | null;
  areaId: string | null;
  sizeM2: number | null;
};
export type AreaRow = { id: string; median: number | null };
export type PropertyRow = { id: string; areaId: string | null; sizeM2: number | null; estimate: number | null };
export type ListingRow = { id: string; dealType: DealType; propertyId: string | null; asking: number | null; gap: number | null };

export type Change = { id: string; value: number | null };
export type RollupPlan = { areas: Change[]; properties: Change[]; listings: Change[]; skippedSightings: number };

// A price of 0 or less is a placeholder, not a price.
const perM2Of = (row: { price: number | null; unit: PriceUnit; sizeM2: number | null }) =>
  row.price === null || row.price <= 0 ? null : normalizePerM2(row.price, row.unit, row.sizeM2);

// Sightings and deals must be the window's (seenAt, agreedAt within WINDOW_DAYS); rent never counts. A sale
// we closed counts once: through its deal, so the OUR_DEAL sighting someone logged for it is dropped.
// Every sale price per m² in each area: our own sales (not fallen through), then sale sightings, leaving out our
// own deal's sighting of a property a deal already counts. The rollup's median and the market note's ranges
// both read this, so they cannot disagree.
export const pricesPerArea = (sightings: readonly SightingRow[], deals: readonly DealSaleRow[] = []) => {
  const perArea = new Map<string, number[]>();
  const inputs = new Map<string, AreaInput[]>();
  const record = (row: DealSaleRow | SightingRow, rate: number | null, excluded: AreaInput['excluded']) => {
    if (!row.areaId || !row.evidence) return;
    const rows = inputs.get(row.areaId) ?? [];
    rows.push({ ...row.evidence, kind: 'unit' in row ? 'sighting' : 'deal', price: row.price,
      unit: 'unit' in row ? row.unit : 'TOTAL', sizeM2: row.sizeM2, rate, excluded });
    inputs.set(row.areaId, rows);
  };
  const add = (areaId: string, perM2: number) => {
    const rates = perArea.get(areaId) ?? [];
    rates.push(perM2);
    perArea.set(areaId, rates);
  };
  const soldByDeal = new Set<string>();
  let skippedSightings = 0;

  for (const d of deals) {
    const perM2 = d.dealType === 'SALE' && !d.fellThrough ? perM2Of({ ...d, unit: 'TOTAL' }) : null;
    if (d.dealType === 'SALE') record(d, perM2, d.fellThrough ? 'cancelled' : perM2 === null ? 'invalid' : null);
    if (perM2 === null || d.areaId === null) continue;
    add(d.areaId, perM2);
    if (d.propertyId !== null) soldByDeal.add(d.propertyId);
  }
  for (const s of sightings) {
    if (s.dealType !== 'SALE') continue;
    if (s.source === 'OUR_DEAL' && s.propertyId !== null && soldByDeal.has(s.propertyId)) {
      record(s, null, 'duplicate');
      continue;
    }
    const perM2 = perM2Of(s);
    record(s, perM2, perM2 === null ? 'invalid' : null);
    if (perM2 === null || s.areaId === null) {
      skippedSightings++;
      continue;
    }
    add(s.areaId, perM2);
  }
  return { perArea, skippedSightings, inputs };
};

export const askingGap = (asking: number | null, estimate: number | null) =>
  asking && asking > 0 && estimate && estimate > 0 ? tenths(((asking - estimate) / estimate) * 100) : null;

export const planRollup = ({
  sightings,
  deals = [],
  areas,
  properties,
  listings,
  prices = pricesPerArea(sightings, deals),
}: {
  prices?: ReturnType<typeof pricesPerArea>;
  sightings: readonly SightingRow[];
  deals?: readonly DealSaleRow[];
  areas: readonly AreaRow[];
  properties: readonly PropertyRow[];
  listings: readonly ListingRow[];
}): RollupPlan => {
  const { perArea, skippedSightings } = prices;

  const medianByArea = new Map(areas.map((a) => [a.id, pounds(median(perArea.get(a.id) ?? []))]));
  const estimateByProperty = new Map(
    properties.map((p) => {
      const areaMedian = p.areaId === null ? null : (medianByArea.get(p.areaId) ?? null);
      return [p.id, areaMedian === null || !p.sizeM2 ? null : pounds(areaMedian * p.sizeM2)];
    }),
  );
  const gap = (l: ListingRow) => {
    const estimate = l.propertyId === null ? null : (estimateByProperty.get(l.propertyId) ?? null);
    return l.dealType === 'SALE' ? askingGap(l.asking, estimate) : null;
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
