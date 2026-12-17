import { type createApi, egpAmount, type Money } from 'src/jobs/api';
import { type DealSaleRow, type DealType, type PriceUnit, type SightingRow } from 'src/jobs/market';

type OnProperty = { propertyId: string | null; property: { areaId: string | null; sizeM2: number | null } | null };

// The sightings and our deals of the window, as the rollup and the market note read them. Only sightings on a
// Property: a group's propertyless sighting waits for #80's weighted estimate, and would otherwise swamp
// skippedSightings.
export const readSalePrices = async (api: Pick<ReturnType<typeof createApi>, 'readAll'>, since: string) => {
  const [sightings, deals] = await Promise.all([
    api.readAll<{ dealType: DealType; source: string; priceUnit: PriceUnit; price: Money } & OnProperty>(
      'sightings',
      'dealType source propertyId priceUnit price { amountMicros currencyCode } property { areaId sizeM2 }',
      `{ seenAt: { gte: "${since}" }, propertyId: { is: NOT_NULL } }`,
    ),
    api.readAll<{ dealType: DealType; stage: string; soldPrice: Money } & OnProperty>(
      'deals',
      'dealType stage propertyId soldPrice { amountMicros currencyCode } property { areaId sizeM2 }',
      `{ agreedAt: { gte: "${since}" } }`,
    ),
  ]);
  return {
    sightings: sightings.map(
      (s): SightingRow => ({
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
