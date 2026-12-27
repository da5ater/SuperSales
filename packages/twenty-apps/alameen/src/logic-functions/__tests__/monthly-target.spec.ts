import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEAL, LISTING } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import route from 'src/logic-functions/monthly-target.logic-function';

const state = vi.hoisted(() => ({ hidden: '', read: vi.fn(), write: vi.fn() }));

vi.mock('src/roles/viewer', async (original) => ({
  ...await original<typeof import('src/roles/viewer')>(),
  readViewerAccess: async () => ({ canRead: () => true, canUpdateField: (_: string, field: string) => field === DEAL.field.collectionDueDate, canReadField: (_: string, field: string) => field !== state.hidden }),
}));
vi.mock('src/jobs/buyer-observations', () => ({ canMeasureFunnel: () => false }));
vi.mock('src/jobs/api', async (original) => ({
  ...await original<typeof import('src/jobs/api')>(),
  createApi: () => ({ readAll: state.read, updateByValueIds: state.write }),
}));

const post = () => route.config.handler({} as Parameters<typeof route.config.handler>[0]);

describe('monthly target inventory visibility', () => {
  beforeEach(() => {
    state.hidden = '';
    state.read.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('excludes a conflicting correction from monthly gross and keeps trusted receipts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    vi.stubEnv('MONTHLY_TARGET', '1000');
    const paidAt = '2026-12-09T12:00:00Z';
    const deal = { id: 'sale', stage: 'CLOSED', agreedAt: paidAt, buyerExpected: egpMoney(1_000), sellerExpected: egpMoney(0) };
    const receipt = { deal, paidAt, purpose: 'BUYER_COMMISSION' };
    const receiptHistory = JSON.stringify([{ id: 'edit', at: paidAt, before: 800, after: 600 }]);
    const payments = [
      { ...receipt, id: 'valid', amount: egpMoney(300) },
      { ...receipt, id: 'conflict', amount: egpMoney(700), receiptHistory },
    ];
    state.read.mockImplementation(async (name: string) => name === 'deals' ? [deal] : name === 'dealPayments' ? payments : []);
    expect(await post()).toMatchObject({
      report: {
        collected: 300, uncertain: true, disputedReceiptIds: ['conflict'], quota: { gap: null, behind: null },
        worksheet: { actual: 300, gap: null, daily: null, sources: { receipts: [{ id: 'valid', amount: 300 }] } },
        months: [{ collected: 300, uncertain: true }], collections: expect.arrayContaining([expect.objectContaining({
          uncertain: true, collected: 300, outstanding: 0, overdue: 0,
          rows: [expect.objectContaining({ uncertain: true, status: 'unknown', disputedReceiptIds: ['conflict'] })],
        })]),
      },
    });
  });

  it('keeps sourcing after a date edit and the corrected balance after a stock refresh', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    vi.stubEnv('MONTHLY_TARGET', '60000');
    const updatedAt = '2026-12-09T12:00:00Z';
    const sale = {
      id: 'sale', stage: 'CLOSED', agreedAt: updatedAt, updatedAt,
      buyerExpected: egpMoney(30_000), sellerExpected: egpMoney(30_000), collectionDueDate: null,
    };
    const stock = {
      id: 'listing', status: 'AVAILABLE', dealType: 'SALE', propertyId: 'flat', lastConfirmedAt: updatedAt,
      property: { areaId: 'north', propertyType: 'FLAT' }, askingPrice: egpMoney(4_000_000),
    };
    const rows: Record<string, unknown[]> = {
      deals: [sale],
      dealPayments: [
        { purpose: 'BUYER_COMMISSION', amount: egpMoney(10_000) },
        { purpose: 'SELLER_COMMISSION', amount: egpMoney(30_000) },
        { purpose: 'DEPOSIT', amount: egpMoney(100_000) },
      ].map((row) => ({ ...row, id: row.purpose, paidAt: updatedAt, deal: { id: sale.id } })),
      areas: [{ id: 'north', name: 'North' }],
      wishes: ['one', 'two'].map((id) => ({
        id, status: 'ACTIVE', dealType: 'SALE', paymentMode: 'CASH', budgetMax: egpMoney(3_000_000),
        buyer: { id, name: { firstName: id, lastName: '' }, buyerStage: 'QUALIFIED' },
        wishAreas: { edges: [{ node: { areaId: 'north' } }] },
      })),
      listings: [stock],
    };
    state.read.mockImplementation(async (name: string, fields: string) =>
      name === 'deals' && fields.includes('soldPrice') ? [] : rows[name] ?? []);
    state.write.mockImplementation(async (_entity, _plural, changes, data) => {
      Object.assign(sale, data(changes[0].value));
      return [sale.id];
    });
    Object.assign(sale, { partnerTermsHistory: JSON.stringify({ confirmation: { id: 'outgoing' } }) });
    rows.dealPayments.push({
      id: 'outgoing', deal: { id: sale.id }, paidAt: updatedAt, amount: egpMoney(10_000), purpose: 'BUYER_COMMISSION',
    });
    const recommendation = { buyerIds: ['one', 'two'] };
    expect(await post()).toMatchObject({
      report: { worksheet: { actual: 40_000, gap: 20_000 }, collections: expect.arrayContaining([expect.objectContaining({ unknown: 20_000 })]) },
      inventoryGap: { recommendation },
    });
    const change = { id: sale.id, updatedAt, field: 'due', date: '2026-12-08' };
    expect(await route.config.handler({ body: { change } } as Parameters<typeof route.config.handler>[0])).toEqual({ saved: true });
    const corrected = { collected: 40_000, collections: expect.arrayContaining([expect.objectContaining({ overdue: 20_000, unknown: 0 })]) };
    expect(await post()).toMatchObject({ report: corrected, inventoryGap: { recommendation } });
    stock.askingPrice = egpMoney(3_000_000);
    expect(await post()).toMatchObject({ report: corrected, inventoryGap: { recommendation: null } });
  });

  it('returns a readable empty snapshot separately from the worksheet', async () => {
    expect(await post()).toMatchObject({ report: { worksheet: { actual: 0 } }, inventoryGap: { buyers: [], homes: [], sales: [] } });
  });

  it('keeps sourcing visible when collection dates are restricted', async () => {
    state.hidden = DEAL.field.collectionDueDate;
    expect(await post()).toMatchObject({ report: { collections: null }, inventoryGap: { buyers: [], homes: [] } });
  });

  it('does not query hidden inventory fields or lose the existing worksheet', async () => {
    state.hidden = LISTING.field.askingPrice;
    expect(await post()).toMatchObject({ report: { worksheet: { actual: 0 }, collections: expect.any(Array) }, inventoryGap: null });
    expect(state.read.mock.calls.map(([table]) => table)).not.toContain('listings');
  });

  it('hides the comparison on nested permission denial', async () => {
    state.read.mockImplementation(async (table: string) => {
      if (table === 'wishes') throw new Error('PERMISSION_DENIED');
      return [];
    });
    expect(await post()).toMatchObject({ report: { worksheet: { actual: 0 }, collections: expect.any(Array) }, inventoryGap: null });
  });

  it('does not disclose inventory when the underlying report is restricted', async () => {
    state.hidden = DEAL.field.stage;
    expect(await post()).toEqual({ report: null, inventoryGap: null });
    expect(state.read).not.toHaveBeenCalled();
  });
});
