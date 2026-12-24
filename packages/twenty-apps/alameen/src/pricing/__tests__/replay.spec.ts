import { describe, expect, it } from 'vitest';

import { median } from 'src/jobs/market';
import { evidenceWeight, interval } from 'src/pricing/range';

type Observation = {
  id: string; canonicalHome: string | null; observed: number | null; edited: number | null;
  agreed: number; closed: number | null; rate: number;
};

// Synthetic immutable versions only. The live CRM has an agreement date, not a closing timestamp.
const freeze = (versions: Observation[], subject: string, cutoff: number) => {
  const earlier = versions.filter((row) => row.canonicalHome && row.canonicalHome !== subject &&
    row.observed !== null && row.observed <= cutoff && row.edited !== null && row.edited <= cutoff &&
    row.closed !== null && row.agreed <= row.closed && row.closed <= cutoff && row.agreed >= cutoff - 180);
  const byId = new Map(earlier.sort((a, b) => a.edited! - b.edited!).map((row) => [row.id, row]));
  return [...new Map([...byId.values()].sort((a, b) => a.agreed - b.agreed).map((row) => [row.canonicalHome, row])).values()];
};

const predict = (pool: Observation[], cutoff: number) => {
  const area = median(pool.map((row) => row.rate));
  const estimate = interval(pool.map((row) => ({ rate: row.rate, weight: evidenceWeight('PROPERTY', 'CLOSED', cutoff - row.agreed) })), 120);
  return {
    baseline: area === null ? null : Math.round(area) * 120,
    weighted: estimate.confidence === 'low' ? null : estimate.range,
  };
};

describe('synthetic time-frozen comparison, no real accuracy claim', () => {
  const earlier = Array.from({ length: 9 }, (_, i) => ({
    id: 'contract' + i, canonicalHome: 'home' + i, observed: 80, edited: 95, agreed: 90, closed: 95, rate: 10000 + i * 1000,
  }));
  const subject = 'caller';
  const cutoff = 100;
  it('keeps the earlier version and rejects every repost, unknown timeline and future close', () => {
    const bad = { ...earlier[0], rate: 999999 };
    const versions = [...earlier, { ...bad, edited: 101 }, { ...bad, id: 'repost', canonicalHome: subject },
      { ...bad, id: 'repost-2', canonicalHome: subject }, { ...bad, canonicalHome: null },
      { ...bad, closed: null }, { ...bad, observed: null }, { ...bad, edited: null }, { ...bad, observed: 101 },
      { ...bad, closed: 101 }, { ...earlier[0], id: 'repeat', agreed: 85 }];
    const frozen = freeze(versions, subject, cutoff);
    expect(frozen).toEqual(earlier);
    const prediction = predict(frozen, cutoff);
    expect(prediction).toEqual({ baseline: 1680000, weighted: {
      low: 1440000, middle: 1680000, high: 1920000, rates: [12000, 14000, 16000],
    } });
    const heldOut = { paid: 1750000, closed: 110 };
    expect(heldOut.closed).toBeGreaterThan(cutoff);
    const { low, middle, high } = prediction.weighted!;
    const error = Math.abs(middle - heldOut.paid);
    expect([error, 100 * error / heldOut.paid, low <= heldOut.paid && heldOut.paid <= high, high - low]).toEqual([70000, 4, true, 480000]);
  });
  it('counts a decline even where the area baseline can answer', () => {
    expect(predict(freeze(earlier.slice(0, 2), subject, cutoff), cutoff)).toEqual({ baseline: 1260000, weighted: null });
    expect(predict([], cutoff)).toEqual({ baseline: null, weighted: null });
  });
});
