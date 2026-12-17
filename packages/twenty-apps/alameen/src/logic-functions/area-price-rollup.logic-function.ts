import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { createApi, egpAmount, egpMoney, type Money } from 'src/jobs/api';
import { planRollup, WINDOW_DAYS, type DealType, type PriceUnit } from 'src/jobs/market';
import { trackedFunction } from 'src/running/track';

// Nightly: each Area's median sale price per m² over the last 180 days (sightings and our own sales), then each Property's market
// estimate (median × size) and each sale Listing's gap to it. Writes only values that changed.
const handler = async () => {
  const started = Date.now();
  const api = createApi();
  const since = new Date(started - WINDOW_DAYS * 86_400_000).toISOString();

  type OnProperty = { propertyId: string | null; property: { areaId: string | null; sizeM2: number | null } | null };
  const [sightings, deals, areas, properties, listings] = await Promise.all([
    api.readAll<{ dealType: DealType; source: string; priceUnit: PriceUnit; price: Money } & OnProperty>(
      'sightings',
      'dealType source propertyId priceUnit price { amountMicros currencyCode } property { areaId sizeM2 }',
      // Only sightings on a Property: a group's propertyless sighting waits for #80's weighted estimate, and would
      // otherwise swamp skippedSightings.
      `{ seenAt: { gte: "${since}" }, propertyId: { is: NOT_NULL } }`,
    ),
    api.readAll<{ dealType: DealType; stage: string; soldPrice: Money } & OnProperty>(
      'deals',
      'dealType stage propertyId soldPrice { amountMicros currencyCode } property { areaId sizeM2 }',
      `{ agreedAt: { gte: "${since}" } }`,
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
      source: s.source,
      propertyId: s.propertyId,
      price: egpAmount(s.price),
      unit: s.priceUnit,
      areaId: s.property?.areaId ?? null,
      sizeM2: s.property?.sizeM2 ?? null,
    })),
    deals: deals.map((d) => ({
      dealType: d.dealType,
      fellThrough: d.stage === 'FELL_THROUGH',
      propertyId: d.propertyId,
      price: egpAmount(d.soldPrice),
      areaId: d.property?.areaId ?? null,
      sizeM2: d.property?.sizeM2 ?? null,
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
    read: { sightings: sightings.length, deals: deals.length, areas: areas.length, properties: properties.length, listings: listings.length },
    written,
    skippedSightings: plan.skippedSightings,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'areaPriceRollup', handler),
  name: 'area-price-rollup',
  description: 'Nightly: area median sale price per m², property market estimates and listing asking gaps',
  // Twenty takes no batch of rows with different values, and the server spends about 10 ms on each row
  // update, so a first run over thousands of rows can pass two minutes. 900 s is Twenty's maximum; a run
  // cut short still converges, since the next one writes only what is still out of date.
  timeoutSeconds: 900,
  // 01:00 worker local time: the desktop's own clock.
  cronTriggerSettings: { pattern: '0 1 * * *' },
});
