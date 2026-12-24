import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { createApi, egpAmount, egpMoney, type Money } from 'src/jobs/api';
import { planRollup, pricesPerArea, WINDOW_DAYS, type DealType } from 'src/jobs/market';
import { readSalePrices } from 'src/jobs/market-read';
import { auditChanges, type AuditedArea } from 'src/jobs/price-audit';
import { trackedFunction, type Run } from 'src/running/track';

// Nightly: each Area's median sale price per m² over the last 180 days (sightings and our own sales), then each Property's market
// estimate (median × size) and each sale Listing's gap to it. Writes only values that changed.
const handler = async (_payload: unknown, run: Run) => {
  if (!run.runId) throw new Error('Missing area price run ID');
  const started = Date.now();
  const api = createApi();
  const since = new Date(started - WINDOW_DAYS * 86_400_000).toISOString();

  const [{ sightings, deals }, areas, properties, listings] = await Promise.all([
    readSalePrices(api, since, new Date(started).toISOString()),
    api.readAll<AuditedArea>('areas', 'id priceAudit medianPricePerM2 { amountMicros currencyCode }'),
    api.readAll<{ id: string; areaId: string | null; sizeM2: number | null; marketEstimate: Money }>(
      'properties',
      'id areaId sizeM2 marketEstimate { amountMicros currencyCode }',
    ),
    api.readAll<{ id: string; dealType: DealType; propertyId: string | null; askingPrice: Money; askingGapPercent: number | null }>(
      'listings',
      'id dealType propertyId askingPrice { amountMicros currencyCode } askingGapPercent',
    ),
  ]);

  const prices = pricesPerArea(sightings, deals);
  const plan = planRollup({
    prices,
    sightings,
    deals,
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

  const updates = auditChanges(areas, plan.areas, prices.inputs, run.runId, new Date(started).toISOString());
  const written = {
    areas: await api.updateByValue('Area', 'Areas', updates, (data) => data),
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
