import { describe, expect, it } from 'vitest';

import { egpMoney } from 'src/jobs/api';
import { type Group } from 'src/pricing/comparisons';
import { difference, evidenceWeight, interval, saleEvidence } from 'src/pricing/range';

const points = (count: number) => Array.from({ length: count }, (_, i) => ({ rate: 13000 + i * 500, weight: 1 }));

describe('owner valuation', () => {
  it('weights precision, source and time independently', () => {
    expect(evidenceWeight('STREET', 'OTHER_OFFICE', 90)).toBeCloseTo(0.2);
    expect(evidenceWeight('AREA', 'OWNER', 180)).toBeCloseTo(0.105);
    expect(evidenceWeight('UNKNOWN', 'CLOSED', 0)).toBe(0);
    for (const days of [-1, 181, NaN]) expect(evidenceWeight('PROPERTY', 'CLOSED', days)).toBe(0);
  });
  it('uses the first rate reaching each cumulative threshold and rounds totals once', () => {
    const five = points(5);
    expect(interval(five.reverse(), 120)).toMatchObject({
      confidence: 'medium', range: { low: 1620000, middle: 1680000, high: 1740000 },
    });
    expect(interval([...five, { rate: 30000, weight: 2 }], 120).range?.middle).toBe(1740000);
    expect(interval(points(15), 120).confidence).toBe('high');
    expect(interval(points(3), 120).confidence).toBe('low');
    expect(interval([...points(2), { rate: 1, weight: 0.01 }], 120).range).toBeNull();
  });
  it('keeps the quartile boundary stable when every sale ages by the same amount', () => {
    expect(interval(points(8).map((point) => ({ ...point, weight: 0.9 })), 120).range?.rates).toEqual([13500, 14500, 15500]);
  });
  it.each([[150, -10], [160, 0], [185, 0], [190, 0], [200, 10], [null, null], [0, null]])('compares %s to the nearest edge', (ask, result) => {
    expect(difference(ask, 160, 190)).toBe(result);
  });
  it('uses one latest completed sale per home and hides low confidence totals', () => {
    const now = Date.parse('2026-10-10');
    const group: Group = {
      home: { id: 'p', name: null, areaId: 'a', street: null, latitude: null, longitude: null, sizeM2: 100, propertyType: 'FLAT', finishing: 'LUX' },
      included: true,
      rows: ['2026-10-11', '2026-10-09', '2026-10-08', '2025-01-01', null, '2026-10-10', '2026-10-10'].map((agreedAt, i) => ({
        exclusion: i === 5 ? 'subject' : null,
        record: { kind: 'deal', item: { agreedAt, id: String(i), propertyId: 'p', name: null, listingId: null,
          stage: i === 6 ? 'CONTRACT_SIGNED' : 'CLOSED', soldPrice: egpMoney(1500000), askingPrice: null } },
      })),
    };
    expect(saleEvidence([group], 120, now).points.map((p) => p.id)).toEqual(['1']);
    const homes = points(5).map((_, i) => ({ ...group, home: { ...group.home!, id: String(i) },
      rows: [{ ...group.rows[1], record: { kind: 'deal' as const, item: { id: String(i), propertyId: String(i), agreedAt: '2026-10-09',
        name: null, listingId: null, stage: 'CLOSED', soldPrice: egpMoney(1500000), askingPrice: null } } }] }));
    expect(saleEvidence(homes.slice(0, 4), 120, now)).toMatchObject({ confidence: 'low', range: null });
    expect(saleEvidence(homes, 120, now).range?.middle).toBe(1800000);
  });
});
