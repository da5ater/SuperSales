import { type createApi, egpAmount, type Money } from 'src/jobs/api';
import { type DealSaleRow, type DealType, type PriceUnit, type SightingRow } from 'src/jobs/market';

type OnProperty = { propertyId: string | null; property: { areaId: string | null; sizeM2: number | null } | null };

// The sightings and our deals of the window, as the rollup and the market note read them. Only sightings on a
// Property: a group's propertyless sighting waits for #80's weighted estimate, and would otherwise swamp
// skippedSightings.
export const readSalePrices = async (api: Pick<ReturnType<typeof createApi>, 'readAll'>, since: string, until = new Date().toISOString()) => {
  const windowFilter = (field: 'seenAt' | 'agreedAt') =>
    `and: [{ ${field}: { gte: "${since}" } }, { ${field}: { lte: "${until}" } }]`;
  const [sightings, deals] = await Promise.all([
    api.readAll<{ id: string; seenAt: string; dealType: DealType; source: string; priceUnit: PriceUnit; price: Money } & OnProperty>(
      'sightings',
      'id seenAt dealType source propertyId priceUnit price { amountMicros currencyCode } property { areaId sizeM2 }',
      `{ ${windowFilter('seenAt')}, propertyId: { is: NOT_NULL } }`,
    ),
    api.readAll<{ id: string; agreedAt: string; dealType: DealType; stage: string; soldPrice: Money } & OnProperty>(
      'deals',
      'id agreedAt dealType stage propertyId soldPrice { amountMicros currencyCode } property { areaId sizeM2 }',
      `{ ${windowFilter('agreedAt')} }`,
    ),
  ]);
  return {
    sightings: sightings.map(
      (s): SightingRow => ({
        evidence: { id: s.id, date: s.seenAt, basis: s.source },
        dealType: s.dealType,
        source: s.source,
        propertyId: s.propertyId,
        price: egpAmount(s.price),
        unit: s.priceUnit,
        areaId: s.property?.areaId ?? null,
        sizeM2: s.property?.sizeM2 ?? null,
      }),
    ),
    deals: deals.map(
      (d): DealSaleRow => ({
        evidence: { id: d.id, date: d.agreedAt, basis: d.stage },
        dealType: d.dealType,
        fellThrough: d.stage === 'FELL_THROUGH',
        propertyId: d.propertyId,
        price: egpAmount(d.soldPrice),
        areaId: d.property?.areaId ?? null,
        sizeM2: d.property?.sizeM2 ?? null,
      }),
    ),
  };
};
