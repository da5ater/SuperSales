import { afterEach, expect, it, vi } from 'vitest';

import { LISTING, uid } from 'src/ids';
import { createApi, egpMoney } from 'src/jobs/api';
import { approveDelivery, deliver, type Entry, inboxSeal, metricsSeal } from 'src/marketing/release-delivery';
import { readShootInputs } from 'src/marketing/shoot-inputs';
import { NO_ACCESS } from 'src/roles/viewer';

const viewer = { canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };
const now = new Date('2026-12-10T12:00:00Z');
const listingId = uid('Downtown');
const campaignId = uid('Reels');
const listing = {
  id: listingId, name: 'Downtown', status: 'AVAILABLE', listedAt: null, updatedAt: now.toISOString(),
  createdAt: '2026-11-01T12:00:00Z', lastConfirmedAt: now.toISOString(), dealType: 'SALE', askingPrice: egpMoney(1800000),
  propertyId: uid('Property'), property: { propertyType: 'FLAT', areaId: 'center', sizeM2: 80 },
};
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

const fixture = () => {
  vi.stubEnv('MONTHLY_TARGET', '60000');
  const accepted = {
    month: '2026-12', day: 10, mode: 'cash', target: 60000, gap: 60000,
    draft: { pipeline: '0', other: '0', commission: '30000', close: '10', held: '30', qualified: '2', viewers: '500', yield: '3', lag: '7', capacity: '3' },
  };
  const wish = {
    id: 'one', status: 'ACTIVE', propertyTypes: ['FLAT'], dealType: 'SALE', budgetMax: egpMoney(1000000),
    paymentMode: 'CASH', buyer: { id: 'buyer', name: { firstName: 'Buyer', lastName: '' }, buyerStage: 'QUALIFIED' },
    wishAreas: { edges: [{ node: { areaId: 'center' } }] },
  };
  const tables: Record<string, Record<string, unknown>[]> = {
    listings: [listing], areas: [{ id: 'center', name: 'Center' }],
    wishes: [wish, { ...wish, id: 'duplicate' }, { ...wish, id: 'rent', dealType: 'RENT' }],
    releasePlans: [{ version: JSON.stringify(accepted) }],
  };
  const api = createApi();
  api.readAll = async <T>(table: string) => structuredClone(tables[table] ?? []) as T[];
  api.readWhereIn = async <T>(table: string, _: string, field: string, ids: readonly string[]) =>
    structuredClone((tables[table] ?? []).filter((row) => ids.includes(String(row[field])))) as T[];
  return { api, tables };
};

it('reuses the current office gap, accepted assumptions, distinct unmet demand and available EGP price', async () => {
  const { api, tables } = fixture();
  tables.listings.push({ ...listing, id: 'withdrawn', status: 'WITHDRAWN' });
  const inputs = await readShootInputs(api, viewer, now);
  expect(inputs).toMatchObject({
    goal: { gap: 60000, mode: 'cash', marketing: 60000, shoots: 3 },
    candidates: [{ listingId, demand: 1, ageDays: 39, price: 1800000, questions: null, results: null }],
  });
  vi.stubEnv('MONTHLY_TARGET', '50000');
  tables.listings[0] = { ...listing, askingPrice: { amountMicros: 9000000, currencyCode: 'USD' }, listedAt: now.toISOString() };
  expect(await readShootInputs(api, viewer, now)).toMatchObject({
    goal: { gap: 50000, marketing: null, shoots: null }, candidates: [{ price: null, ageDays: 0 }],
  });
});

it('uses a confirmed cut and its signed observation window after a second, empty card is created', async () => {
  const { api, tables } = fixture();
  vi.stubEnv('MEDIA_APPROVAL_KEY', 'a'.repeat(64));
  vi.stubEnv('APPLICATION_ID', uid('app'));
  vi.useFakeTimers().setSystemTime(new Date('2026-11-02T12:00:00Z'));
  const version = 'c'.repeat(64);
  const entry: Entry = {
    id: uid('Entry'), generation: 1, approval: null,
    slot: { account: 'manual', channel: 'MANUAL', copy: 'Flat', format: 'REEL', photoId: null, cairo: '2026-11-02T14:00' },
  };
  approveDelivery(entry, { campaignId, listingId, version, cutId: 'B', account: entry.slot.account, channel: entry.slot.channel,
    mediaRevision: 1, exportId: uid('export'), sha256: 'abc' }, null);
  const approval = entry.approval;
  if (!approval || approval === 'STALE' || !('source' in approval)) throw Error('Missing delivery');
  deliver({ action: 'confirm', id: entry.id, version, campaignId, revision: 1 }, entry, approval, {});
  const data = { version, startsOn: '2026-11-01', endsOn: '2026-11-20', updatedAt: '2026-11-22T10:00:00Z',
    metrics: { source: 'Page', views: 8000 } };
  const releasePlan = {
    entries: [entry], inbox: { threads: [], seal: inboxSeal(campaignId, []) },
    observations: [{ data, seal: metricsSeal(campaignId, data) },
      { data: { ...data, startsOn: '2026-11-03', updatedAt: now.toISOString() }, seal: 'forged' }],
  };
  tables.marketingCampaigns = [
    { id: campaignId, listingId, releasePlan, releaseRevision: 2 },
    { id: uid('new draft'), listingId, releasePlan: null },
  ];
  const candidate = (await readShootInputs(api, viewer, now))?.candidates[0];
  expect(candidate?.campaignId).toBe(campaignId);
  expect(candidate?.results?.cuts[0].posts[0].observation).toEqual(data);
  if (!entry.approval || typeof entry.approval !== 'object' || !('source' in entry.approval)) throw Error('Missing receipt');
  entry.approval.seal = 'forged';
  expect((await readShootInputs(api, viewer, now))?.candidates[0].results).toBeNull();
});

it('refuses hidden fields before touching campaign or office records', async () => {
  const api = createApi();
  api.readAll = vi.fn();
  expect(await readShootInputs(api, NO_ACCESS, now)).toBeNull();
  expect(await readShootInputs(api, { ...viewer, canReadField: (_, field) => field !== LISTING.field.askingPrice }, now)).toBeNull();
  expect(api.readAll).not.toHaveBeenCalled();
});
