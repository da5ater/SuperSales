import { expect, it, vi } from 'vitest';

import { readSalePrices } from 'src/jobs/market-read';

it.each(['2026-07-01T00:00:00.000Z', '2026-07-01T23:59:59.999Z'])(
  'uses inclusive, single-operator date predicates for both sources through %s', async (until) => {
    const since = new Date(Date.parse(until) - 180 * 86_400_000).toISOString();
    const readAll = vi.fn().mockResolvedValue([]);
    await readSalePrices({ readAll }, since, until);
    expect(readAll).toHaveBeenCalledWith('sightings', expect.any(String),
      `{ and: [{ seenAt: { gte: "${since}" } }, { seenAt: { lte: "${until}" } }], propertyId: { is: NOT_NULL } }`);
    expect(readAll).toHaveBeenCalledWith('deals', expect.any(String),
      `{ and: [{ agreedAt: { gte: "${since}" } }, { agreedAt: { lte: "${until}" } }] }`);
  },
);
