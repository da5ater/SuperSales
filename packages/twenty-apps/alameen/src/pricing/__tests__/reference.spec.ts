import { describe, expect, it, vi } from 'vitest';

import { AREA } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { pricesPerArea, type SightingRow } from 'src/jobs/market';
import { auditChanges, explainAudit, type AuditedArea } from 'src/jobs/price-audit';
import { type Sources } from 'src/pricing/read';
import { inReviewQueue, priceEdit, readReference } from 'src/pricing/reference';
import { NO_ACCESS } from 'src/roles/viewer';

const area: AuditedArea = { id: 'a', medianPricePerM2: egpMoney(14800), priceAudit: null };
const quote = (id: string, price: number, date = '2026-06-20'): SightingRow => ({
  price, evidence: { id, date, basis: 'OWNER' }, propertyId: 'flat', unit: 'TOTAL', dealType: 'SALE', areaId: 'a', sizeM2: 120, source: 'OWNER',
});
const first = auditChanges([area], [{ id: 'a', value: 14583 }], pricesPerArea([
  quote('one', 1750000), quote('old', 1750000, '2026-01-01'),
]).inputs, 'first', '2026-06-21')[0].value;
const saved = { id: 'a', ...first };

describe('area reference provenance', () => {
  it('preserves a legacy value without guessing its inputs or author, and exposes rounding', () => {
    expect(explainAudit(null, 14800)).toBeNull();
    expect(explainAudit(first.priceAudit, 14583)).toMatchObject({ raw: 1750000 / 120, value: 14583, previous: null, priorValue: 14800 });
    expect(explainAudit(first.priceAudit, 15000)).toBeNull();
  });
  it('ignores reorder and reruns, detects edits, entries, expiry, and retains exactly one previous run', () => {
    const repeat = pricesPerArea([quote('old', 1750000, '2026-01-01'), quote('one', 1750000)]).inputs;
    expect(auditChanges([saved], [], repeat, 'repeat', '2026-06-22')).toEqual([]);
    const changed = pricesPerArea([quote('one', 1800000), quote('two', 1800000)]).inputs;
    const next = auditChanges([saved], [{ id: 'a', value: 15000 }], changed, 'second', '2026-07-01')[0].value;
    expect(explainAudit(next.priceAudit, 15000)).toMatchObject({
      previous: { runId: 'first' }, runId: 'second', inputs: [{ change: 'changed' }, { change: 'entered' }], departed: [{ change: 'expired' }],
    });
    expect(auditChanges([saved], [], pricesPerArea([quote('one', 1750000)]).inputs, 'other', '2026-06-22')).toHaveLength(1);
  });
  it('attributes only a matching field edit and never guesses a name for an application', () => {
    const event = { happensAt: '2026-09-10', properties: { diff: { medianPricePerM2: { before: egpMoney(14583), after: egpMoney(15000) } } },
      workspaceMember: { name: { firstName: 'س', lastName: 'ص' } } };
    expect(priceEdit([event], 15000)?.writer).toBe('س ص');
    expect(priceEdit([event], 16000)).toBeNull();
    const restored = { ...event, properties: { diff: { medianPricePerM2: { before: egpMoney(14583), after: egpMoney(14583) } } } };
    expect(priceEdit([restored], 14583)).toEqual({ writer: 'س ص', at: event.happensAt, before: 14583 });
    expect(priceEdit([{ ...event, workspaceMember: null }], 15000)?.writer).toBe('');
  });
  it('never selects private audit fields for a viewer without source access', async () => {
    const readWhereIn = vi.fn().mockResolvedValueOnce([saved]).mockResolvedValueOnce([{ askingGapPercent: 2.9 }]);
    const data: Sources = { listing: { id: 'l', propertyId: 'p', name: null, dealType: 'SALE', askingPrice: egpMoney(1800000),
      listedAt: null, lastConfirmedAt: '2026-01-01', status: 'UNCONFIRMED' }, home: { id: 'p', areaId: 'a', name: null, sizeM2: 120,
      finishing: null, propertyType: null, street: null, latitude: null, longitude: null }, area: { id: 'a', name: null },
      deals: null, originals: null, promotions: null, quotes: null };
    expect(await readReference({ readWhereIn }, NO_ACCESS, data)).toBeNull();
    expect(readWhereIn).not.toHaveBeenCalled();
    const viewer = { ...NO_ACCESS, canRead: () => true, canReadField: (_: string, field: string) => field !== AREA.field.priceAudit };
    expect(await readReference({ readWhereIn }, viewer, data)).toMatchObject({ audit: null, total: 1749960, queued: false });
    expect(JSON.stringify(readWhereIn.mock.calls)).not.toContain('priceAudit');
    for (const [ask, expected] of [[2400000, 37.1], [null, null]] as const) {
      readWhereIn.mockResolvedValueOnce([saved]).mockResolvedValueOnce([{ askingGapPercent: 2.9 }]);
      const changed = { ...data, listing: { ...data.listing, askingPrice: egpMoney(ask) } };
      expect(await readReference({ readWhereIn }, viewer, changed)).toMatchObject({ gap: expected, storedGap: 2.9, queued: false });
    }
    readWhereIn.mockResolvedValueOnce([{ ...saved, medianPricePerM2: egpMoney(10000) }]).mockResolvedValueOnce([{ askingGapPercent: 2.9 }]);
    expect(await readReference({ readWhereIn }, viewer, data)).toMatchObject({ gap: 50, storedGap: 2.9, queued: false });
    readWhereIn.mockResolvedValueOnce([saved]).mockResolvedValueOnce([{ askingGapPercent: 25 }]).mockResolvedValueOnce([{
      happensAt: '2026-06-22', workspaceMember: { name: { firstName: 'س', lastName: 'ص' } },
      properties: { diff: { medianPricePerM2: { before: egpMoney(17000), after: egpMoney(14583) } } },
    }]);
    expect(await readReference({ readWhereIn }, { ...viewer, canReadField: () => true }, data))
      .toMatchObject({ edit: { writer: 'س ص' }, gap: 2.9, storedGap: 25, queued: true });
  });
  it('separates stale confirmation from the rounded queue threshold', () => {
    for (const gap of [null, -30, 0, 2.9, 20]) expect(inReviewQueue(gap, 'UNCONFIRMED')).toBe(false);
    expect(inReviewQueue(20.1, 'UNCONFIRMED')).toBe(true);
    for (const status of ['SOLD', 'WITHDRAWN']) expect(inReviewQueue(30, status)).toBe(false);
  });
});
