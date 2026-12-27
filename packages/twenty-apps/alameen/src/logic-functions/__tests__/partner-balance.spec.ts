import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEAL, DEAL_PAYMENT, OPS_EVENT, uid } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { type PartnerRequest, type PartnerResponse } from 'src/jobs/partner-balance';
import route from 'src/logic-functions/partner-balance.logic-function';

type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  hidden: '',
  locked: '',
  loseGuard: false,
  interruptPayout: false,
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
      return state.tables[table];
    },
    readWhereIn: async (table: string, _: string, field: string, ids: string[]) =>
      state.tables[table].filter((row) => ids.includes(String(row[field]))),
    createMany: async (_: string, plural: string, [row]: Row[]) => {
      if (state.interruptPayout && plural === 'DealPayments') throw new Error('Interrupted payout');
      const rows = state.tables[plural[0].toLowerCase() + plural.slice(1)];
      if (rows.some((r) => row.id === r.id)) throw new Error('A duplicate entry was detected');
      rows.push(row);
      return 1;
    },
    updateByValue: async (_: string, _plural: string, [change]: { id: string; value: Row }[], patch: (value: Row) => Row, guard: string) => {
      const deal = state.tables.deals.find((row) => row.id === change.id);
      if (state.loseGuard || !deal || !guard.includes(String(deal.updatedAt))) return 0;
      Object.assign(deal, patch(change.value), { updatedAt: new Date(Date.parse(String(deal.updatedAt)) + 1000).toISOString() });
      return 1;
    },
  }),
}));

const post = (body: PartnerRequest) =>
  route.config.handler({ body } as Parameters<typeof route.config.handler>[0]) as Promise<PartnerResponse>;

const dealId = uid('partner.sale');
const listingId = uid('partner.flat');
const officeId = uid('partner.office');
const agreedAt = '2026-01-10T12:00:00.000Z';
const updatedAt = '2026-01-16T12:00:00.000Z';
const draft = { action: 'draft', dealId, updatedAt } as const;
const reply = (text: string) => post({ action: 'reply', dealId, updatedAt, text });
const confirm = (replyId: string) => post({ action: 'confirm', dealId, updatedAt, replyId });
const read = async () => (await post({ action: 'read' })).rows![0];
const answer = 'EGP 10000 2026-01-15';

describe('partner settlements', () => {
  beforeEach(() => {
    state.hidden = state.locked = '';
    state.read.mockClear();
    state.loseGuard = false;
    state.interruptPayout = false;
    state.tables = {
      deals: [{
        id: dealId, name: 'Downtown', listingId, partnerOfficeId: officeId, agreedAt, updatedAt, stage: 'CLOSED',
        soldPrice: egpMoney(1_750_000), buyerPercent: 0, sellerPercent: 2, buyerAgreedAmount: null, sellerAgreedAmount: null,
        realtorSharePercent: 20, partnerSharePercent: 50,
        partnerTermsHistory: JSON.stringify({ listingId, officeId, original: 50, overrides: [],
          copied: { id: uid('partner.original'), sharePercent: 50, sharedAt: '2026-01-05T12:00:00Z' } }),
      }],
      listingShares: [{ id: uid('partner.original'), listingId, officeId, sharePercent: 50, sharedAt: '2026-01-05T12:00:00Z' }],
      dealPayments: [],
      opsEvents: [],
    };
  });

  it('keeps contracted shares separate from a disputed incoming receipt', async () => {
    const payment = { dealId, purpose: 'SELLER_COMMISSION', paidAt: agreedAt };
    state.tables.dealPayments.push(
      { ...payment, id: uid('trusted'), amount: egpMoney(300) },
      { ...payment, id: uid('disputed'), amount: egpMoney(700), receiptHistory: JSON.stringify([
        { id: 'edit', at: updatedAt, before: 800, after: 600 },
      ]) },
    );
    expect(await read()).toMatchObject({ received: 300, uncertain: true, share: 17_500, owed: 17_500 });
  });

  it('does not offer provisional terms as a saved agreement before the first calculation', async () => {
    Object.assign(state.tables.deals[0], { partnerTermsHistory: null, partnerSharePercent: null });
    expect(await read()).toMatchObject({ copied: null, eligible: { percent: 50 }, pending: true, canEdit: false });
    expect(await post(draft)).toMatchObject({ error: 'conflict' });
    expect(state.tables.opsEvents).toHaveLength(0);
  });

  it('records the confirmed evidence once, then applies an override without changing receipts or the original agreement', async () => {
    await post(draft);
    await post(draft);
    expect(state.tables.opsEvents).toHaveLength(1);
    expect(state.tables.opsEvents[0]).toMatchObject({
      subjectId: dealId, payload: { simulated: true, text: expect.stringContaining(agreedAt) },
    });
    await reply('Maybe');
    expect((await read()).candidate).toBeNull();
    await reply(answer);
    await reply(answer);
    const before = await read();
    expect(before).toMatchObject({ expected: 35_000, share: 17_500, owed: 17_500, internal: 3_500 });
    expect(before.replies).toHaveLength(2);
    const { replyId } = before.candidate!;
    expect(await confirm(uid('wrong.reply'))).toMatchObject({ error: 'conflict' });
    expect(state.tables.dealPayments).toHaveLength(0);
    await confirm(replyId);
    await confirm(replyId);
    expect(state.tables.dealPayments).toEqual([expect.objectContaining({
      dealId, purpose: 'PARTNER_PAYOUT', amount: egpMoney(10_000), paidAt: '2026-01-15T12:00:00.000Z',
      notes: expect.stringContaining(replyId),
    })]);
    expect(JSON.parse(String(state.tables.dealPayments[0].receiptHistory))).toMatchObject({
      kind: 'partner-payout', dealId, replyId, amount: 10_000, paidAt: '2026-01-15T12:00:00.000Z',
    });
    const paid = await read();
    expect(paid).toMatchObject({ received: 0, paid: 10_000, owed: 7_500, candidate: null });
    const change = { action: 'override', dealId, updatedAt: paid.updatedAt, percent: 40, reason: 'Amendment' } as const;
    await post(change);
    await post(change);
    state.tables.listingShares.push({ id: uid('new'), listingId, officeId, sharePercent: 70, sharedAt: '2026-01-20T12:00:00Z' });
    expect(await read()).toMatchObject({
      copied: { percent: 50 }, prospective: { percent: 70 }, overrides: [{ from: 50, to: 40, reason: 'Amendment' }],
      share: 14_000, paid: 10_000, owed: 4_000, internal: 4_200, received: 0,
    });
    expect(state.tables.deals[0]).toMatchObject({ partnerPaidAmount: egpMoney(10_000), partnerOwedAmount: egpMoney(4_000) });
  });

  it.each([
    { amount: egpMoney(15_000) }, { paidAt: '2026-01-14T12:00:00Z' },
    { purpose: 'BUYER_COMMISSION' }, { dealId: uid('other.sale') },
  ])('shows a dispute for a changed confirmed payout, including legacy rows without payment history (%o)', async (change) => {
    await post(draft);
    await reply(answer);
    await confirm((await read()).candidate!.replyId);
    const payment = state.tables.dealPayments[0];
    payment.receiptHistory = null;
    expect(await read()).toMatchObject({ paid: 10_000, owed: 7_500, disputedPayout: null });
    Object.assign(payment, change);
    const disputed = await read();
    expect(disputed).toMatchObject({
      disputedPayout: { amount: 10_000, paidAt: '2026-01-15T12:00:00.000Z' },
      received: 0, paid: null, owed: null, canEdit: false, candidate: null,
    });
    expect(await post({ action: 'override', dealId, updatedAt: disputed.updatedAt, percent: 40, reason: 'Edit' }))
      .toMatchObject({ error: 'conflict' });
  });

  it('resumes an interrupted confirmation without replacing the evidence or creating duplicate payments', async () => {
    await post(draft);
    await reply(answer);
    const { replyId } = (await read()).candidate!;
    state.interruptPayout = true;
    await expect(confirm(replyId)).rejects.toThrow('Interrupted payout');
    const saved = state.tables.deals[0].partnerTermsHistory;
    const interrupted = await read();
    expect(interrupted).toMatchObject({ owed: null, canEdit: false, candidate: { replyId, amount: 10_000 } });
    state.interruptPayout = false;
    const request = { action: 'confirm', dealId, replyId, updatedAt: interrupted.updatedAt } as const;
    expect(await post(request)).toMatchObject({ rows: [{ paid: 10_000, owed: 7_500, disputedPayout: null }] });
    await post(request);
    expect(state.tables.dealPayments).toHaveLength(1);
    expect(state.tables.deals[0].partnerTermsHistory).toBe(saved);
  });

  it.each([null, {}, { id: 'p', replyId: 'r', at: updatedAt, paidAt: agreedAt, amount: -1 }])(
    'rejects malformed confirmation history (%o)', async (confirmation) => {
      const deal = state.tables.deals[0];
      deal.partnerTermsHistory = JSON.stringify({ ...JSON.parse(String(deal.partnerTermsHistory)), confirmation });
      expect(await read()).toMatchObject({ issue: 'invalid', canEdit: false, owed: null, candidate: null });
    },
  );

  it('continues to reflect corrections to an unconfirmed manual payout', async () => {
    const payment = { id: uid('manual'), dealId, purpose: 'PARTNER_PAYOUT', paidAt: agreedAt, amount: egpMoney(10_000) };
    state.tables.dealPayments.push(payment);
    expect(await read()).toMatchObject({ paid: 10_000, owed: 7_500, disputedPayout: null });
    payment.amount = egpMoney(15_000);
    expect(await read()).toMatchObject({ paid: 15_000, owed: 2_500, disputedPayout: null });
  });

  it('leaves payments untouched if a competing deal edit wins the confirmation guard', async () => {
    await post(draft);
    await reply(answer);
    const preview = await read();
    state.loseGuard = true;
    expect(await confirm(preview.candidate!.replyId)).toMatchObject({ error: 'conflict' });
    expect(state.tables.dealPayments).toHaveLength(0);
  });

  it('blocks confirmation when a payout with an unknown amount appears after preview', async () => {
    await post(draft);
    await reply(answer);
    const preview = await read();
    state.tables.dealPayments.push({
      id: uid('unknown'), dealId, purpose: 'PARTNER_PAYOUT', amount: null, paidAt: '2026-01-14T12:00:00Z',
    });
    expect(await read()).toMatchObject({ paid: null, owed: null, candidate: null });
    expect(await confirm(preview.candidate!.replyId)).toMatchObject({ error: 'conflict' });
    expect(state.tables.dealPayments).toHaveLength(1);
  });

  it('rechecks the inbox when a contradictory reply arrives after preview', async () => {
    await post(draft);
    await reply(answer);
    const preview = await read();
    await reply('EGP 9000 2026-01-15');
    expect(await read()).toMatchObject({ conflict: true, candidate: null });
    expect(await confirm(preview.candidate!.replyId)).toMatchObject({ error: 'conflict' });
    expect(state.tables.dealPayments).toHaveLength(0);
  });

  it.each(['مش متأكد', 'EGP 0 2026-01-15', 'EGP 10000 2026-02-31', 'EGP 10000 2026-01-09', 'EGP 20000 2026-01-15'])(
    'refuses confirmation without valid evidence within the balance (%s)', async (text) => {
      await post(draft);
      await reply(text);
      const row = await read();
      expect(row.candidate).toBeNull();
      expect(await confirm(row.replies[0].id)).toMatchObject({ error: 'conflict' });
      expect(state.tables.dealPayments).toHaveLength(0);
    },
  );

  it('permits a corrected date but still blocks a denial of payment', async () => {
    await post(draft);
    await reply('EGP 10000 2026-01-09');
    expect((await read()).candidate).toBeNull();
    await reply(answer);
    expect((await read()).candidate?.amount).toBe(10_000);
    await reply('No payment was made');
    expect(await read()).toMatchObject({ conflict: true, candidate: null });
    expect(state.tables.dealPayments).toHaveLength(0);
  });

  it('matches existing payouts by Cairo day across UTC midnight', async () => {
    state.tables.dealPayments.push({
      id: uid('previous'), dealId, purpose: 'PARTNER_PAYOUT', amount: egpMoney(5_000), paidAt: '2026-01-14T22:30:00Z',
    });
    await post(draft);
    await reply('EGP 5000 2026-01-15');
    expect(await read()).toMatchObject({ paid: 5_000, owed: 12_500, candidate: null });
  });

  it('blocks restricted reads before fetching records and refuses confirmation after write access changes', async () => {
    for (const field of [OPS_EVENT.field.payload, DEAL.field.partnerTermsHistory, DEAL_PAYMENT.field.receiptHistory]) {
      state.hidden = field;
      expect(await post({ action: 'read' })).toEqual({ rows: null, error: 'forbidden' });
    }
    expect(state.read).not.toHaveBeenCalled();
    state.hidden = '';
    await post(draft);
    await reply(answer);
    const preview = await read();
    state.locked = DEAL_PAYMENT.field.receiptHistory;
    expect(await confirm(preview.candidate!.replyId)).toEqual({ rows: null, error: 'forbidden' });
    expect(state.tables.dealPayments).toHaveLength(0);
    state.locked = DEAL_PAYMENT.field.amount;
    expect(await confirm(preview.candidate!.replyId)).toEqual({ rows: null, error: 'forbidden' });
    expect(state.tables.dealPayments).toHaveLength(0);
  });
});
