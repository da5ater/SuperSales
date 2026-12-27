import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEAL, DEAL_PAYMENT, uid } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { type CommissionRequest, type CommissionResponse } from 'src/jobs/commission';
import route from 'src/logic-functions/commission.logic-function';

const state = vi.hoisted(() => ({
  deal: {} as Record<string, unknown>,
  otherDeals: [] as Record<string, unknown>[],
  payments: [] as Record<string, unknown>[],
  hidden: '',
  locked: '',
  skip: '',
  read: vi.fn(),
}));

vi.mock('src/roles/viewer', () => ({
  readViewerAccess: async () => ({
    canRead: () => true,
    canUpdate: () => true,
    canReadField: (_: string, field: string) => field !== state.hidden,
    canUpdateField: (_: string, field: string) => field !== state.locked,
  }),
}));

vi.mock('src/jobs/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('src/jobs/api')>(),
  createApi: () => ({
    readAll: async (table: string) => {
      state.read();
      return table === 'deals' ? [state.deal, ...state.otherDeals] : state.payments;
    },
    readWhereIn: async (table: string, _: string, field: string, ids: string[]) => {
      state.read();
      return (table === 'deals' ? [state.deal] : state.payments).filter((row) => ids.includes(String(row[field])));
    },
    createMany: async (_: string, _plural: string, [row]: Record<string, unknown>[]) => {
      if (state.payments.some((p) => row.id === p.id)) throw new Error('A duplicate entry was detected');
      state.payments.push({ ...row, receiptHistory: null, updatedAt: '2026-12-03T00:00:00.000Z' });
      return 1;
    },
    updateByValue: async (table: string, _: string, [change]: { id: string; value: object }[], patch: (value: object) => object, guard: string) => {
      const row = table === 'Deal' ? state.deal : state.payments.find((p) => p.id === change.id);
      if (!row || !guard.includes(String(row.updatedAt)) || state.skip === table) return 0;
      Object.assign(row, patch(change.value), { updatedAt: new Date(Date.parse(String(row.updatedAt)) + 1000).toISOString() });
      return 1;
    },
  }),
}));

const post = (body: CommissionRequest) =>
  route.config.handler({ body } as Parameters<typeof route.config.handler>[0]) as Promise<CommissionResponse>;

const dealId = uid('sample.deal');
const paidAt = '2026-12-02T12:00:00.000Z';
const updatedAt = '2026-12-03T00:00:00.000Z';
const buyer = { action: 'add', dealId, id: uid('sample.buyer'), purpose: 'BUYER_COMMISSION', amount: 10_000, paidAt } as const;
const correct = { action: 'correct', dealId, id: uid('sample.correction'), paymentId: buyer.id, updatedAt, amount: 12_000 } as const;
const terms = { action: 'terms', dealId, updatedAt, side: 'buyer', percent: 2, agreed: null } as const;

describe('commission board and linked deal', () => {
  afterEach(() => { vi.useRealTimers(); });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T05:00:00Z'));
    state.deal = {
      id: dealId, name: 'Sample', stage: 'CLOSED', soldPrice: egpMoney(3_000_000), updatedAt,
      buyerPercent: 1, sellerPercent: 1, buyerAgreedAmount: null, sellerAgreedAmount: null,
    };
    state.otherDeals = [];
    state.payments = [];
    state.hidden = state.locked = state.skip = '';
    state.read.mockClear();
  });

  it('includes Cairo noon today but excludes tomorrow until the Cairo date changes', async () => {
    const noon = '2026-12-03T12:00:00.000Z';
    const midnight = '2026-12-03T22:00:00.000Z';
    expect(await post({ ...buyer, paidAt: midnight })).toMatchObject({ error: 'invalid' });
    expect(state.payments).toHaveLength(0);
    await post({ ...buyer, paidAt: noon });
    state.payments.push({ ...state.payments[0], id: uid('future'), paidAt: midnight });
    expect(await post({})).toMatchObject({ deals: [{ buyer: { collected: 10_000 } }] });
    vi.setSystemTime(new Date(midnight));
    expect(await post({})).toMatchObject({ deals: [{ buyer: { collected: 20_000 } }] });
  });

  it('keeps a relabelled confirmed payout out of incoming totals and corrections', async () => {
    await post(buyer);
    state.deal.partnerTermsHistory = JSON.stringify({ confirmation: { id: buyer.id } });
    expect(await post({})).toMatchObject({ deals: [{ buyer: { collected: 0 }, payments: [] }] });
    expect(await post(correct)).toMatchObject({ error: 'conflict' });
    await post({ ...terms, updatedAt: String(state.deal.updatedAt) });
    expect(state.deal.buyerCollected).toEqual(egpMoney(0));
  });

  it('keeps a moved payout out of persisted totals after editing the destination deal', async () => {
    await post(buyer);
    state.otherDeals.push({
      id: uid('origin'), stage: 'FELL_THROUGH', partnerTermsHistory: JSON.stringify({ confirmation: { id: buyer.id } }),
    });
    const result = await post({ ...terms, updatedAt: String(state.deal.updatedAt) });
    expect(result.deals).toMatchObject([{ buyer: { expected: 60_000, collected: 0 }, payments: [] }]);
    expect(state.deal).toMatchObject({ buyerExpected: egpMoney(60_000), buyerCollected: egpMoney(0) });
    expect(await post(correct)).toMatchObject({ error: 'conflict' });
  });

  it('reconciles two sides on reload and leaves receipts alone when recording a deposit', async () => {
    await post(buyer);
    await post(buyer);
    await post({ ...buyer, id: uid('sample.seller'), purpose: 'SELLER_COMMISSION' as const, amount: 30_000 });
    await post({ ...buyer, id: uid('sample.deposit'), purpose: 'DEPOSIT' as const, amount: 100_000 });
    expect(state.payments).toHaveLength(3);
    expect(state.deal).toMatchObject({
      buyerCollected: egpMoney(10_000), sellerCollected: egpMoney(30_000),
      commissionUncollected: egpMoney(20_000), depositAmount: egpMoney(100_000),
    });
    expect(await post({})).toMatchObject({ deals: [{
      buyer: { expected: 30_000, collected: 10_000, uncollected: 20_000 },
      seller: { expected: 30_000, collected: 30_000, uncollected: 0 },
    }] });
    expect(await post({ ...buyer, amount: 14_000 })).toMatchObject({ error: 'conflict' });
  });

  it('replays a correction after losing the projection write and preserves the original receipt and side through reversal', async () => {
    await post(buyer);
    state.skip = 'Deal';
    expect(await post(correct)).toMatchObject({ error: 'retry' });
    state.skip = '';
    const payment = (await post(correct)).deals![0].payments[0];
    expect(payment.history).toEqual([{ id: correct.id, at: expect.any(String), before: 10_000, after: 12_000 }]);
    expect(payment.history?.[0].at).not.toBe(paidAt);
    expect(state.deal.buyerCollected).toEqual(egpMoney(12_000));
    expect(await post({ ...correct, id: uid('stale') })).toMatchObject({ error: 'conflict' });
    const reverse = { ...correct, action: 'reverse', amount: 0, updatedAt: payment.updatedAt, id: uid('reverse') } as const;
    await post(reverse);
    await post(reverse);
    await post(buyer);
    expect((await post({})).deals![0].payments).toEqual([{
      id: buyer.id, purpose: buyer.purpose, paidAt, amount: 0, updatedAt: expect.any(String),
      history: [...payment.history!, { id: reverse.id, at: expect.any(String), before: 12_000, after: 0 }],
    }]);
    expect(state.deal.buyerCollected).toEqual(egpMoney(0));
  });

  it('applies explicit zero over a percentage and rejects stale edits and foreign overrides', async () => {
    const deal = (await post(terms)).deals![0];
    expect(deal.buyer.expected).toBe(60_000);
    expect(await post({ ...terms, agreed: 0 })).toMatchObject({ error: 'conflict' });
    await post({ ...terms, updatedAt: deal.updatedAt, agreed: 0 });
    expect(state.deal).toMatchObject({ buyerExpected: egpMoney(0), sellerExpected: egpMoney(30_000) });
    state.deal.buyerAgreedAmount = { amountMicros: 1_000_000, currencyCode: 'USD' };
    expect(await post({ ...terms, updatedAt: String(state.deal.updatedAt) })).toMatchObject({ error: 'conflict' });
  });

  it('identifies the party and the agreed amount even when it is explicitly zero', async () => {
    state.deal.buyer = { name: { firstName: 'Sample', lastName: 'Buyer' } };
    state.deal.sellerAgreedAmount = egpMoney(0);
    expect(await post({})).toMatchObject({ deals: [{
      buyer: { source: 'percent', personName: 'Sample Buyer' }, seller: { source: 'agreed', expected: 0 },
    }] });
  });

  it('blocks a missing confirmed payout id from being reused for incoming money', async () => {
    state.deal.partnerTermsHistory = JSON.stringify({ confirmation: { id: buyer.id } });
    expect(await post(buyer)).toMatchObject({ error: 'conflict' });
    expect(state.payments).toHaveLength(0);
    state.hidden = DEAL.field.partnerTermsHistory;
    expect(await post(buyer)).toEqual({ deals: null, error: 'forbidden' });
  });

  it('denies hidden fields before reading, and locked projections before accepting money', async () => {
    state.hidden = DEAL_PAYMENT.field.receiptHistory;
    expect(await post({})).toEqual({ deals: null, error: 'forbidden' });
    state.hidden = '';
    state.locked = DEAL.field.buyerCollected;
    expect(await post(buyer)).toEqual({ deals: null, error: 'forbidden' });
    expect(state.read).not.toHaveBeenCalled();
    expect(state.payments).toHaveLength(0);
  });

  it('keeps damaged evidence visible without counting or overwriting it', async () => {
    await post(buyer);
    state.payments[0].receiptHistory = 'broken';
    expect(await post({})).toMatchObject({ deals: [{
      buyer: { collected: 0, uncertain: true, uncollected: null }, payments: [{ id: buyer.id, amount: 10_000, history: null }],
    }] });
    expect(await post(correct)).toMatchObject({ error: 'conflict' });
  });

  it('keeps conflicting corrections visible and refuses to treat a stale payment as a retry', async () => {
    await post(buyer);
    await post(correct);
    state.payments[0].amount = egpMoney(13_000);
    expect(await post({})).toMatchObject({ deals: [{ payments: [{
      history: null, conflictingHistory: [{ id: correct.id, before: 10_000, after: 12_000 }],
    }] }] });
    const edited = await post({ ...terms, updatedAt: String(state.deal.updatedAt) });
    expect(edited.deals).toMatchObject([{ uncertain: true, buyer: { expected: 60_000, collected: 0, uncollected: null } }]);
    expect(state.deal).toMatchObject({ buyerCollected: egpMoney(0), commissionUncollected: egpMoney(30_000) });
    expect(await post(buyer)).toMatchObject({ error: 'conflict' });
    expect(await post(correct)).toMatchObject({ error: 'conflict' });
    expect(state.payments).toHaveLength(1);
  });

  it('rejects invalid amounts, malformed dates and adjustments to deposits', async () => {
    expect(await post({ ...buyer, amount: -1 })).toMatchObject({ error: 'invalid' });
    expect(await post({ ...buyer, paidAt: '2026-02-31T12:00:00.000Z' })).toMatchObject({ error: 'invalid' });
    await post({ ...buyer, purpose: 'DEPOSIT' as const });
    expect(await post(correct)).toMatchObject({ error: 'conflict' });
    expect(state.payments[0].amount).toEqual(egpMoney(10_000));
  });
});
