import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi, egpAmount, egpMoney, type Money } from 'src/jobs/api';
import { planRollup, WINDOW_DAYS, type DealType, type PriceUnit } from 'src/jobs/market';

// Nightly: each Area's median sale price per m² over the last 180 days, then each Property's market
// estimate (median × size) and each sale Listing's gap to it. Writes only values that changed.
const handler = async () => {
  const started = Date.now();
  const api = createApi();
  const since = new Date(started - WINDOW_DAYS * 86_400_000).toISOString();

  const [sightings, areas, properties, listings] = await Promise.all([
    api.readAll<{ dealType: DealType; priceUnit: PriceUnit; price: Money; property: { areaId: string | null; sizeM2: number | null } | null }>(
      'sightings',
      'dealType priceUnit price { amountMicros currencyCode } property { areaId sizeM2 }',
      `{ seenAt: { gte: "${since}" } }`,
    ),
    api.readAll<{ id: string; medianPricePerM2: Money }>('areas', 'id medianPricePerM2 { amountMicros currencyCode }'),
    api.readAll<{ id: string; areaId: string | null; sizeM2: number | null; marketEstimate: Money }>(
      'properties',
      'id areaId sizeM2 marketEstimate { amountMicros currencyCode }',
    ),
    api.readAll<{ id: string; dealType: DealType; propertyId: string | null; askingPrice: Money; askingGapPercent: number | null }>(
      'listings',
      'id dealType propertyId askingPrice { amountMicros currencyCode } askingGapPercent',
    ),
  ]);

  const plan = planRollup({
    sightings: sightings.map((s) => ({
      dealType: s.dealType,
      price: egpAmount(s.price),
      unit: s.priceUnit,
      areaId: s.property?.areaId ?? null,
      sizeM2: s.property?.sizeM2 ?? null,
    })),
    areas: areas.map((a) => ({ id: a.id, median: egpAmount(a.medianPricePerM2) })),
    properties: properties.map((p) => ({ id: p.id, areaId: p.areaId, sizeM2: p.sizeM2, estimate: egpAmount(p.marketEstimate) })),
    listings: listings.map((l) => ({
      id: l.id,
      dealType: l.dealType,
      propertyId: l.propertyId,
      asking: egpAmount(l.askingPrice),
      gap: l.askingGapPercent,
    })),
  });

  const written = {
    areas: await api.updateByValue('Area', 'Areas', plan.areas, (v) => ({ medianPricePerM2: egpMoney(v) })),
    properties: await api.updateByValue('Property', 'Properties', plan.properties, (v) => ({ marketEstimate: egpMoney(v) })),
    listings: await api.updateByValue('Listing', 'Listings', plan.listings, (v) => ({ askingGapPercent: v })),
  };
  const summary = {
    read: { sightings: sightings.length, areas: areas.length, properties: properties.length, listings: listings.length },
    written,
    skippedSightings: plan.skippedSightings,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.areaPriceRollup,
  name: 'area-price-rollup',
  description: 'Nightly: area median sale price per m², property market estimates and listing asking gaps',
  timeoutSeconds: 120,
  handler,
  // 23:00 UTC is 01:00 in Cairo.
  cronTriggerSettings: { pattern: '0 23 * * *' },
});
