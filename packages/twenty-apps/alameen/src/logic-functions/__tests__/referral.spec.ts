import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEAL, DEAL_B67, PERSON_B67, uid } from 'src/ids';
import { egpMoney, WITH_DELETED } from 'src/jobs/api';
import { type ReferralRequest, type ReferralResponse } from 'src/jobs/referral';
import route from 'src/logic-functions/referral.logic-function';

type Row = Record<string, unknown>;
type Filter = { [key: string]: Filter | string | number };

const state = vi.hoisted(() => ({
  deals: [] as Row[],
  people: [] as Row[],
  reads: 0,
  writes: 0,
  hidden: '',
  locked: '',
  deniedObject: '',
  beforeWrite: undefined as ((data: Row) => Promise<void>) | undefined,
}));

vi.mock('src/roles/viewer', async (importOriginal) => ({
  ...await importOriginal<typeof import('src/roles/viewer')>(),
  readViewerAccess: async () => ({
    canRead: (object: string) => object !== state.deniedObject,
    canUpdate: (object: string) => object !== state.deniedObject,
    canReadField: (_object: string, field: string) => field !== state.hidden,
    canUpdateField: (_object: string, field: string) => field !== state.locked,
  }),
}));

const matches = (record: unknown, filter: Filter): boolean => {
  if (Array.isArray(filter.and)) return filter.and.every((part: Filter) => matches(record, part)) &&
    matches(record, Object.fromEntries(Object.entries(filter).filter(([field]) => field !== 'and')));
  if ('gte' in filter) return String(record) >= String(filter.gte);
  if ('lt' in filter) return String(record) < String(filter.lt);
  if ('eq' in filter) return record === filter.eq;
  if ('is' in filter) return record == null && filter.is === 'NULL';
  return Object.entries(filter).every(([field, condition]) => matches((record as Row | null)?.[field], condition as Filter));
};

vi.mock('src/jobs/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('src/jobs/api')>(),
  createApi: () => ({
    readAll: async () => {
      state.reads++;
      return structuredClone(state.deals);
    },
    readWhereIn: async (table: string, _fields: string, field: string, values: string[], extra = '') => {
      state.reads++;
      const rows = table === 'deals' ? state.deals : state.people;
      return structuredClone(rows.filter((row) => values.includes(String(row[field])) && (extra === WITH_DELETED || (row.deletedAt === null && row.mergedIntoId == null))));
    },
    gql: async (query: string, { filter, data }: { filter: Filter; data: Row }) => {
      if (!query.includes('updateDeals')) throw new Error('Unexpected operation');
      await state.beforeWrite?.(data);
      const deal = state.deals.find((row) => matches(row, filter));
      if (!deal) return { updateDeals: [] };
      state.writes++;
      Object.assign(deal, data);
      return { updateDeals: [{ id: deal.id }] };
    },
  }),
}));

const post = (body: ReferralRequest = {}) =>
  route.config.handler({ body } as Parameters<typeof route.config.handler>[0]) as Promise<ReferralResponse>;

const dealId = uid('referral.sample.deal');
const buyerId = uid('referral.sample.buyer');
const introducerId = uid('referral.sample.introducer');
const recipientId = uid('referral.sample.recipient');
const person = (id: string, firstName: string, referredById: string | null = null) =>
  ({ id, name: { firstName }, referredById, deletedAt: null });
const terms = '٥٬٠٠٠ جنيه بعد توقيع العقد';
const approve = (version: string, amount = 5_000) => ({
  action: 'approve', dealId, version, recipientId, amount, terms,
} as const);
const settle = (version: string) => ({ action: 'settle', dealId, version } as const);
const readCard = async () => (await post()).deals![0];

describe('referral agreements and settlements', () => {
  beforeEach(() => {
    state.deals = [{
      id: dealId, name: 'Sample land sale', updatedAt: '2026-12-19T12:00:00.000Z', buyerId, dealType: 'SALE', stage: 'CLOSED', referrerId: null,
      referralReward: egpMoney(null), referralRewardStatus: null, referralRewardTerms: null,
      referralAgreementRevision: null, referralRewardPaidAt: null, deletedAt: null,
      buyerCollected: egpMoney(10_000), sellerCollected: egpMoney(20_000), partnerOwedAmount: egpMoney(7_000),
    }];
    state.people = [person(buyerId, 'Buyer', introducerId), person(introducerId, 'Introducer'), person(recipientId, 'Recipient')];
    state.reads = state.writes = 0;
    state.hidden = state.locked = state.deniedObject = '';
    state.beforeWrite = undefined;
  });

  it('requires explicit agreement and keeps the introduced buyer, introducer and recipient distinct', async () => {
    state.deals[0].referrerId = introducerId;
    state.deals[0].referralReward = egpMoney(5_000);
    state.deals[0].referralRewardStatus = 'OWED';
    const draft = await post();
    expect(draft).toMatchObject({
      deals: [{ status: 'UNAPPROVED', buyer: { id: buyerId }, introducer: { id: introducerId }, recipient: { id: introducerId }, canSettle: false }],
      obligations: [],
      subtotal: 0,
    });
    expect(await post(settle(draft.deals![0].version))).toMatchObject({ error: 'conflict' });
    expect(await post(approve(draft.deals![0].version))).toMatchObject({
      deals: [{ status: 'OWED', amount: 5_000, terms, introducer: { id: introducerId }, recipient: { id: recipientId }, canSettle: true }],
      obligations: [{ id: `referral:${dealId}`, kind: 'referral', dealId, amount: 5_000 }],
      subtotal: 5_000,
    });
    expect(state.deals[0]).toMatchObject({
      referrerId: recipientId, buyerCollected: egpMoney(10_000), sellerCollected: egpMoney(20_000), partnerOwedAmount: egpMoney(7_000),
    });
  });

  it('rejects a changed sale during initial approval without filtering on empty text', async () => {
    state.beforeWrite = async () => { state.deals[0].updatedAt = '2026-12-19T12:00:01.000Z'; };
    expect(await post(approve((await readCard()).version))).toMatchObject({ error: 'conflict' });
    expect(state.writes).toBe(0);
  });

  it('replays an identical approval without replacing its revision', async () => {
    const request = approve((await readCard()).version);
    const first = await post(request);
    expect(await post(request)).toEqual(first);
    expect(state.writes).toBe(1);
  });

  it('records one server-dated settlement across concurrent requests and a later retry', async () => {
    await post(approve((await readCard()).version));
    const { version } = await readCard();
    const paidAt = '2026-12-20T13:00:00.000Z';
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(paidAt));
      const [first, second] = await Promise.all([post(settle(version)), post(settle(version))]);
      for (const result of [first, second]) {
        expect(result).toMatchObject({ deals: [{ status: 'PAID', paidAt, canApprove: false, canSettle: false }], obligations: [], subtotal: 0 });
      }
      vi.setSystemTime(new Date('2026-12-21T13:00:00.000Z'));
      await expect(post(settle(version))).resolves.toMatchObject({ deals: [{ status: 'PAID', paidAt }] });
      await expect(post(approve(version, 6_000))).resolves.toMatchObject({ error: 'conflict' });
      expect(await readCard()).toMatchObject({ status: 'PAID', amount: 5_000, terms, paidAt });
      expect(state.writes).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not settle an agreement corrected while the settlement write was in flight', async () => {
    await post(approve((await readCard()).version));
    const { version } = await readCard();
    state.beforeWrite = async (data) => {
      if (data.referralRewardStatus !== 'PAID') return;
      expect(await post(approve(version, 6_000))).toMatchObject({ subtotal: 6_000 });
    };
    expect(await post(settle(version))).toMatchObject({ error: 'conflict' });
    expect(await post(approve(version, 7_000))).toMatchObject({ error: 'conflict' });
    expect(await readCard()).toMatchObject({ status: 'OWED', amount: 6_000, paidAt: null });
  });

  it('requires a live buyer introduction and a sale, and rejects invalid recipient or amount', async () => {
    const { version } = await readCard();
    expect(await post({ ...approve(version), amount: 5_000.01 })).toMatchObject({ error: 'invalid' });
    expect(await post({ ...approve(version), terms: ' ' })).toMatchObject({ error: 'invalid' });
    expect(await post({ ...approve(version), recipientId: uid('missing') })).toMatchObject({ error: 'conflict' });
    state.deals[0].dealType = 'RENT';
    expect(await post(approve(version))).toMatchObject({ error: 'conflict' });
    state.deals[0].dealType = 'SALE';
    state.people[0].referredById = null;
    expect(await post(approve(version))).toMatchObject({ error: 'conflict' });
    expect(state.writes).toBe(0);
  });

  it('rejects a raw amount edit and preserves the introduction recorded at approval', async () => {
    await post(approve((await readCard()).version));
    const { version } = await readCard();
    state.deals[0].referralReward = egpMoney(7_000);
    expect(await post(settle(version))).toMatchObject({ error: 'conflict' });
    expect(await post()).toMatchObject({ deals: [{ status: 'UNAPPROVED' }], obligations: [], subtotal: 0 });
    state.deals[0].referralReward = egpMoney(5_000);
    state.people[0].referredById = recipientId;
    expect(await post(settle(version))).toMatchObject({ deals: [{ status: 'PAID', introducer: { id: introducerId } }] });
  });

  it('requires a new review after the sale buyer changes, even for an approved reward', async () => {
    await post(approve((await readCard()).version));
    const { version } = await readCard();
    state.deals[0].buyerId = recipientId;
    expect(await post(settle(version))).toMatchObject({ error: 'conflict' });
    expect(await post(approve(version, 6000))).toMatchObject({ error: 'conflict' });
    const refreshed = await readCard();
    expect(refreshed).toMatchObject({ buyerChanged: true, amount: 5000, buyer: { id: buyerId } });
    expect(await post(settle(refreshed.version))).toMatchObject({ deals: [{ status: 'PAID', amount: 5000 }] });
  });

  it('keeps the parties to the agreement when the sale buyer is corrected', async () => {
    await post(approve((await readCard()).version));
    state.deals[0].buyerId = recipientId;
    const parties = { buyer: { id: buyerId }, introducer: { id: introducerId }, buyerChanged: true };
    expect(await post()).toMatchObject({ subtotal: 5000, deals: [{ ...parties, status: 'OWED' }] });
    state.deals[0].buyerId = null;
    expect(await post()).toMatchObject({ subtotal: 5000, deals: [{ ...parties, status: 'OWED', canSettle: true }] });
    await post(approve((await readCard()).version, 6000));
    await post(settle((await readCard()).version));
    state.deals[0].buyerId = recipientId;
    expect(await readCard()).toMatchObject({ ...parties, status: 'PAID', amount: 6000 });
  });

  it('follows merged introducers through the surviving person before and after settlement', async () => {
    await post(approve((await readCard()).version));
    const second = person(uid('intro.second'), 'Second');
    const keeper = person(uid('intro.keeper'), 'Keeper');
    state.people.push(second, keeper);
    state.people[0].referredById = keeper.id;
    Object.assign(state.people[1], { mergedIntoId: second.id, deletedAt: new Date().toISOString() });
    Object.assign(second, { mergedIntoId: keeper.id, deletedAt: new Date().toISOString() });
    const parties = { introducer: { id: keeper.id }, recipient: { id: recipientId } };
    expect(await readCard()).toMatchObject({ ...parties, status: 'OWED' });
    await post(settle((await readCard()).version));
    expect(await readCard()).toMatchObject({ ...parties, status: 'PAID' });
  });

  it('keeps the amount owed after a buyer merge and refuses an unconfirmed recipient change', async () => {
    await post(approve((await readCard()).version));
    const keeper = person(uid('buyer.keeper'), 'Keeper');
    state.people.push(keeper);
    Object.assign(state.people[0], { mergedIntoId: keeper.id, deletedAt: new Date().toISOString() });
    state.deals[0].buyerId = keeper.id;
    expect(await readCard()).toMatchObject({ buyer: { id: keeper.id }, buyerChanged: false });
    expect(await post()).toMatchObject({ subtotal: 5000, deals: [{ status: 'OWED', canSettle: true }] });
    state.deals[0].referrerId = keeper.id;
    expect(await post()).toMatchObject({ subtotal: 5000, deals: [{ status: 'OWED', canSettle: false }] });
    expect(await post(settle((await readCard()).version))).toMatchObject({ error: 'conflict' });
    await post({ ...approve((await readCard()).version), recipientId: keeper.id });
    expect(await post(settle((await readCard()).version))).toMatchObject({ subtotal: 0, deals: [{ status: 'PAID' }] });
  });

  it('honors object and field restrictions before reading or writing money', async () => {
    state.deniedObject = DEAL.object;
    expect(await post()).toMatchObject({ error: 'forbidden' });
    state.deniedObject = '';
    state.hidden = PERSON_B67.referredBy;
    expect(await post()).toMatchObject({ error: 'forbidden' });
    expect(state.reads).toBe(0);
    state.hidden = '';
    const { version } = await readCard();
    state.locked = DEAL_B67.referralRewardTerms;
    expect(await post(approve(version))).toMatchObject({ error: 'forbidden' });
    state.locked = DEAL_B67.referralRewardPaidAt;
    expect(await post(approve(version))).toMatchObject({ subtotal: 5_000, deals: [{ canSettle: false }] });
    expect(await post(settle((await readCard()).version))).toMatchObject({ error: 'forbidden' });
    expect(state.writes).toBe(1);
  });

  it('preserves a historical paid reward without requiring an agreement or writing a new date', async () => {
    Object.assign(state.deals[0], { referrerId: recipientId, referralReward: egpMoney(5_000), referralRewardStatus: 'PAID' });
    const { version } = await readCard();
    expect(await post(settle(version))).toMatchObject({ error: 'conflict' });
    expect(await post(approve(version))).toMatchObject({ error: 'conflict' });
    expect(await post()).toMatchObject({ deals: [{ status: 'PAID', amount: 5_000, paidAt: null }], obligations: [], subtotal: 0 });
    expect(state.writes).toBe(0);
  });
});
