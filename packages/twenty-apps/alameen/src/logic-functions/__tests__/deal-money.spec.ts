import { afterEach, expect, it, vi } from 'vitest';

import { egpMoney, guardOn } from 'src/jobs/api';
import job from 'src/logic-functions/deal-money.logic-function';

vi.mock('src/running/track', () => ({
  trackedFunction: (_module: unknown, _name: string, handler: unknown) => ({ handler }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([null, 20])('protects a corrected deal while writing its unchanged peer (default share %s)', async (share) => {
  const deal = {
    stage: 'CLOSED', dealType: 'SALE', soldPrice: egpMoney(2_000_000), buyerPercent: 1, sellerPercent: 1,
    depositAt: null, agreedAt: '2026-12-01T00:00:00Z', realtorSharePercent: null, realtor: { realtorSharePercent: share },
  };
  const deals = [
    { ...deal, id: 'corrected', updatedAt: '2026-12-01T01:00:00.000Z' },
    { ...deal, id: 'unchanged', updatedAt: '2026-12-01T02:00:00.000Z' },
  ];
  const payments = deals.map(({ id }) => ({ dealId: id, purpose: 'BUYER_COMMISSION', amount: egpMoney(100), paidAt: deal.agreedAt }));
  const writes: unknown[] = [];
  let dealsRead = false;
  let paymentsReadFirst = false;
  vi.stubGlobal('fetch', async (_url: string, { body }: { body: string }) => {
    const { query, variables } = JSON.parse(body);
    const page = (rows: unknown[]) => ({ edges: rows.map((node) => ({ node })), pageInfo: { hasNextPage: false } });
    if (query.includes('deals(')) {
      await Promise.resolve();
      dealsRead = true;
      return Response.json({ data: { deals: page(deals) } });
    }
    if (query.includes('dealPayments(')) {
      paymentsReadFirst = !dealsRead;
      return Response.json({ data: { dealPayments: page(payments) } });
    }
    if (query.includes('listingShares(')) return Response.json({ data: { listingShares: page([]) } });
    // The board corrected the first payment and wrote fresh totals after this run read the payments.
    const revisions = ['2026-12-01T03:00:00.000Z', deals[1].updatedAt];
    const updated = deals.filter(({ id }, i) => (variables.ids?.includes(id) ?? query.includes(id)) && (!query.includes('updatedAt') || query.includes(guardOn(revisions[i]))));
    for (const { id } of updated) writes.push({ id, ...variables.data });
    return Response.json({ data: { updateDeals: updated } });
  });

  const result = await job.config.handler({} as Parameters<typeof job.config.handler>[0]);
  expect(writes).toEqual([expect.objectContaining({
    id: 'unchanged', buyerCollected: egpMoney(100), ...(share === null ? {} : { realtorSharePercent: share }),
  })]);
  expect(result).toMatchObject({ written: 1, filledPercents: share === null ? 0 : 1, editedMeanwhile: 1 });
  expect(paymentsReadFirst).toBe(false);
});
