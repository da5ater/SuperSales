import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CALL, DEAL, DEAL_PAYMENT } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { type CollectionReport } from 'src/jobs/collection-gap';
import route from 'src/logic-functions/monthly-target.logic-function';

const state = vi.hoisted(() => ({ hidden: '', followUp: false, read: vi.fn(), write: vi.fn() }));

vi.mock('src/jobs/api', async (original) => ({
  ...await original<typeof import('src/jobs/api')>(),
  createApi: () => ({ readAll: state.read, updateByValueIds: state.write }),
}));

vi.mock('src/roles/viewer', async (original) => ({
  ...await original<typeof import('src/roles/viewer')>(),
  readViewerAccess: async () => ({
    canRead: (object: string) => [DEAL.object, DEAL_PAYMENT.object, CALL.object].includes(object),
    canReadField: (_: string, id: string) => id !== state.hidden,
    canUpdateField: (_: string, id: string) => id === DEAL.field.collectionDueDate || (state.followUp && id === DEAL.field.collectionFollowUpDate),
  }),
}));

const request = () => route.config.handler({} as Parameters<typeof route.config.handler>[0]) as Promise<{ report: CollectionReport | null }>;
const sale = {
  id: 'sample', name: 'Sample', stage: 'CLOSED', agreedAt: '2026-12-01T11:00:00Z',
  buyerExpected: egpMoney(1_000), sellerExpected: egpMoney(0), updatedAt: '2026-12-08T15:00:00Z',
  collectionDueDate: '2026-12-04', collectionFollowUpDate: '2026-12-15',
};
const payment = {
  id: 'incoming', deal: { id: sale.id }, purpose: 'BUYER_COMMISSION',
  amount: egpMoney(600), paidAt: '2026-12-05T11:30:00Z',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T17:00:00Z'));
  state.hidden = '';
  state.followUp = false;
  state.write.mockReset().mockResolvedValue([sale.id]);
  state.read.mockReset().mockImplementation(async (name: string) => {
    if (name === 'deals') return [sale];
    if (name !== 'dealPayments') return [];
    return [
      payment, payment,
      { ...payment, id: 'future', paidAt: '2026-12-10T22:00:00Z' },
      { ...payment, id: 'partner', purpose: 'PARTNER_PAYOUT' },
      { ...payment, id: 'void', amount: egpMoney(0) },
      { ...payment, id: 'other', amount: { amountMicros: 3_000_000, currencyCode: 'USD' } },
    ];
  });
});

afterEach(() => {
  vi.useRealTimers();
});

it('links the same net correction once to the original receipt in the monthly worksheet and the agreement cohort', async () => {
  const { report } = await request();
  expect(report?.collected).toBe(600);
  expect(report?.worksheet.sources.receipts).toEqual([{
    entity: 'dealPayment', id: payment.id, dealId: sale.id, amount: 600, at: payment.paidAt,
  }]);
  expect(report?.collections?.[0]).toMatchObject({
    collected: 600, overdue: 400, paidLate: 600,
    rows: [{
      id: sale.id, dueDate: sale.collectionDueDate, followUpDate: sale.collectionFollowUpDate,
      updatedAt: sale.updatedAt, canEditDue: true, canEditFollowUp: false,
      receipts: [{ id: payment.id, paidAt: payment.paidAt, amount: 600, late: true }],
    }],
  });
});

it('omits restricted collection fields from the query and response while retaining permitted totals', async () => {
  state.hidden = DEAL.field.collectionDueDate;
  expect((await request()).report).toMatchObject({ collected: 600, collections: null });
  expect(state.read.mock.calls.find(([name]) => name === 'deals')?.[1]).not.toContain('collectionDueDate');
});

it.each([DEAL_PAYMENT.field.amount, DEAL_PAYMENT.field.receiptHistory, DEAL.field.partnerTermsHistory])(
  'denies the report before reading any rows when evidence is hidden (%s)', async (field) => {
    state.hidden = field;
    expect(await request()).toEqual({ report: null, inventoryGap: null });
    expect(state.read).not.toHaveBeenCalled();
  },
);

const save = (field: string, date: string | null, updatedAt = sale.updatedAt) =>
  route.config.handler({ body: { change: { id: sale.id, updatedAt, field, date } } } as Parameters<typeof route.config.handler>[0]);

it('returns only the save result for a restricted update', async () => {
  state.hidden = DEAL_PAYMENT.field.amount;
  expect(await save('due', null)).toEqual({ saved: false });
  expect(state.read).not.toHaveBeenCalled();
  expect(state.write).not.toHaveBeenCalled();
});

it('changes only the selected date and rejects invalid or stale edits', async () => {
  expect(await save('due', '2026-02-30')).toEqual({ saved: false });
  expect(await save('due', null, '2026-12-08T10:00:00Z')).toEqual({ saved: false });
  expect(await save('stage', null)).toEqual({ saved: false });
  expect(await save('due', '2026-12-12')).toEqual({ saved: true });
  expect(state.write).toHaveBeenCalledTimes(1);
  const [, , changes, data, guard] = state.write.mock.calls[0];
  expect(changes).toEqual([{ id: sale.id, value: '2026-12-12' }]);
  expect(data(changes[0].value)).toEqual({ collectionDueDate: '2026-12-12' });
  expect(guard).toContain('2026-12-08T15:00:00.000Z');
  state.write.mockResolvedValueOnce([]);
  expect(await save('due', null)).toEqual({ saved: false });
});

it('keeps earlier late receipts but refuses disputed follow-ups and restores them after reconciliation', async () => {
  state.followUp = true;
  const receiptHistory = JSON.stringify([{ id: 'edit', at: sale.updatedAt, before: 800, after: 200 }]);
  const edited = { ...payment, id: 'conflict', amount: egpMoney(700), receiptHistory };
  state.read.mockImplementation(async (name: string) => name === 'deals' ? [sale] : name === 'dealPayments' ? [payment, edited] : []);
  expect((await request()).report?.collections?.[0]).toMatchObject({
    collected: 600, paidLate: 600, overdue: 0, uncertain: true,
    rows: [{ status: 'unknown', canEditFollowUp: false, disputedReceiptIds: ['conflict'] }],
  });
  expect(await save('followUp', '2026-12-11')).toEqual({ saved: false });
  edited.amount = egpMoney(200);
  expect((await request()).report?.collections?.[0]).toMatchObject({ collected: 800, paidLate: 800, overdue: 200 });
  expect(await save('followUp', '2026-12-11')).toEqual({ saved: true });
});

it('only drafts an internal follow-up on an overdue deal with update permission', async () => {
  expect(await save('followUp', '2026-12-11')).toEqual({ saved: false });
  state.followUp = true;
  expect(await save('followUp', '2026-12-09')).toEqual({ saved: false });
  state.read.mockResolvedValueOnce([{ ...sale, collectionDueDate: null }]);
  expect(await save('followUp', '2026-12-11')).toEqual({ saved: false });
  expect(await save('followUp', '2026-12-11')).toEqual({ saved: true });
  expect(state.write).toHaveBeenCalledTimes(1);
  const [, , changes, data] = state.write.mock.calls[0];
  expect(data(changes[0].value)).toEqual({ collectionFollowUpDate: '2026-12-11' });
});
