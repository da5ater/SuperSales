import { describe, expect, it } from 'vitest';

import { commissionFields, commissionMoney, commissionTotals, datedReceipt, grossReceipt, receiptChanges } from 'src/jobs/commission';
import {
  type DealInput,
  type DealMoney,
  dealMoney,
  type PaymentRow,
  planDealMoney,
  type ShareRow,
  shareNames,
  type StoredMoney,
} from 'src/jobs/deal-money';
import { FOREIGN } from 'src/jobs/match';
import { cairoMonth, monthByMonth } from 'src/jobs/monthly-target';
import { overridePartner, partnerTerms } from 'src/jobs/partner-terms';

const deal = (over: Partial<DealInput> = {}): DealInput => ({
  id: 'd',
  stage: 'CLOSED',
  dealType: 'SALE',
  soldPrice: 2_000_000,
  terms: { buyer: { percent: 1, agreed: null }, seller: { percent: 1, agreed: null } },
  partner: null,
  realtorSharePercent: null,
  realtorDefaultPercent: null,
  agreedAt: '2026-12-01T00:00:00.000Z',
  listedAt: null,
  sizeM2: null,
  ...over,
});
const pay = (purpose: PaymentRow['purpose'], amount: PaymentRow['amount'], over: Partial<PaymentRow> = {}): PaymentRow => ({
  dealId: 'd',
  purpose,
  amount,
  paidAt: '2026-12-02T10:00:00.000Z',
  ...over,
});
// What a deal created empty in the UI holds: column defaults only.
const EMPTY: StoredMoney = {
  buyer: { expected: null, collected: null, uncollected: null, status: 'UNPRICED' },
  seller: { expected: null, collected: null, uncollected: null, status: 'UNPRICED' },
  uncollected: null,
  status: 'UNPRICED',
  depositAmount: null,
  depositAt: null,
  pricePerM2: null,
  monthsToSell: null,
  partnerShare: null,
  partnerPaid: null,
  partnerOwed: null,
  realtorShare: null,
};
// A deal storing exactly what the job would write.
const stored = ({ fill: _fill, ...money }: DealMoney): StoredMoney => money;
// Runs the planner, then stores what it wrote, the way two job runs in a row would.
const twoRuns = (input: DealInput, payments: PaymentRow[], before: StoredMoney = EMPTY) => {
  const first = planDealMoney([{ ...input, stored: before }], payments);
  const after = first.changes[0]?.value ?? before;
  const second = planDealMoney([{ ...input, stored: after as StoredMoney }], payments);
  return { first, second, after };
};

describe('commission receipts', () => {
  const sale = deal({ soldPrice: 3_000_000 });
  const buyer = pay('BUYER_COMMISSION', 10_000);
  const seller = pay('SELLER_COMMISSION', 30_000);

  it('uses the same gross receipts on the board and the deal, independent of deposits and payouts', () => {
    const payments = [buyer, seller, pay('DEPOSIT', 100_000), pay('PARTNER_PAYOUT', 15_000)];
    const totals = { expected: 60_000, collected: 40_000, outstanding: 20_000 };
    const projection = commissionMoney(sale, payments);
    expect(commissionTotals(commissionMoney(sale, [buyer, seller]))).toEqual(totals);
    expect(commissionTotals(projection)).toEqual(totals);
    expect(projection.buyer.uncollected).toBe(20_000);
    expect(projection.seller.uncollected).toBe(0);
    expect(commissionFields(projection)).toEqual(commissionFields(dealMoney(sale, payments)));
    expect(payments.map(grossReceipt)).toEqual([10_000, 30_000, 0, 0]);
  });

  it('keeps an undated imported deposit separate without inventing its date', () => {
    const deposit = { ...pay('DEPOSIT', 100_000), paidAt: '' };
    expect(commissionMoney(sale, [buyer, seller, deposit])).toMatchObject({
      depositAt: null, depositAmount: 100_000, uncollected: 20_000,
    });
  });

  it('recalculates the edited side only and honors an explicit zero', () => {
    const withRate = { ...sale, terms: { ...sale.terms, buyer: { percent: 2, agreed: null } } };
    const override = { ...sale, terms: { ...sale.terms, buyer: { percent: 2, agreed: 0 } } };
    expect(commissionTotals(commissionMoney(withRate, [buyer, seller]))).toEqual({ expected: 90_000, collected: 40_000, outstanding: 50_000 });
    expect(commissionTotals(commissionMoney(override, [buyer]))).toEqual({ expected: 30_000, collected: 10_000, outstanding: 30_000 });
  });

  it('restates the receipt month once when corrected or reversed in the next Cairo month', () => {
    const paidAt = '2026-11-30T21:59:00Z';
    const correction = { id: 'c', at: '2026-11-30T22:01:00Z', before: 10_000, after: 8_000 };
    const reversal = { id: 'r', at: '2026-12-01T07:00:00Z', before: 8_000, after: 0 };
    const month = cairoMonth(new Date(correction.at));
    const months = (row: PaymentRow) => monthByMonth(month, { deals: [{ agreedAt: paidAt, expected: 60_000 }], payments: [datedReceipt(row)] });
    const corrected = { ...buyer, id: 'original', paidAt, receiptHistory: JSON.stringify([correction]), amount: 8_000 };
    const reversed = { ...corrected, receiptHistory: JSON.stringify([correction, reversal]), amount: 0 };
    expect(receiptChanges(corrected.receiptHistory)).toEqual([correction]);
    expect(receiptChanges(reversed.receiptHistory)).toEqual([correction, reversal]);
    const replay = twoRuns(sale, [corrected, seller]);
    expect(replay.after.buyer.collected).toBe(8_000);
    expect(replay.second.changes).toEqual([]);
    expect(months(corrected)).toMatchObject([{ month: '2026-12', collected: 0 }, { month: '2026-11', collected: 8_000 }]);
    expect(months(reversed)).toMatchObject([{ month: '2026-12', collected: 0 }, { month: '2026-11', collected: 0 }]);
    expect(commissionTotals(dealMoney(sale, [reversed, seller]))).toEqual({ expected: 60_000, collected: 30_000, outstanding: 30_000 });
  });

  it('keeps older trusted payments across a disputed correction and reconciles only once', () => {
    const change = { id: 'c', at: buyer.paidAt, before: 800, after: 600 };
    const conflict = { ...buyer, amount: 700, receiptHistory: JSON.stringify([change]) };
    const { after, second } = twoRuns(sale, [buyer, seller, conflict]);
    expect(after).toMatchObject({
      buyer: { expected: 30_000, collected: 10_000, uncollected: null, uncertain: true },
      seller: { collected: 30_000, uncollected: 0 }, uncollected: null, status: 'UNPRICED',
    });
    expect(second.changes).toHaveLength(0);
    expect(grossReceipt(conflict)).toBe(0);
    expect(grossReceipt({ ...conflict, amount: 600 })).toBe(600);
  });

  it('rejects out-of-order and unsafe corrections without losing older fractional EGP receipts', () => {
    const correction = { id: 'edit', at: '2026-12-03T09:00:00Z', before: 250.25, after: 200 };
    const receipt = (changes: typeof correction[]) => grossReceipt({ ...buyer, amount: 200, receiptHistory: JSON.stringify(changes) });
    expect(receipt([correction])).toBe(200);
    expect(receipt([{ ...correction, before: 0.0000001 }])).toBe(0);
    expect(receipt([{ ...correction, at: '2099-12-01T00:00:00Z' }])).toBe(0);
    expect(receipt([{ ...correction, after: 210 }, { ...correction, id: 'edit2', before: 210, at: buyer.paidAt }])).toBe(0);
  });

  it('rejects damaged history and excludes nonreceipts from gross', () => {
    const change = { id: 'c', at: buyer.paidAt, before: 10_000, after: 8_000 };
    expect(receiptChanges(null)).toEqual([]);
    expect(receiptChanges('broken')).toBeNull();
    expect(receiptChanges(JSON.stringify([{ ...change, before: { toString: null } }]))).toBeNull();
    expect(receiptChanges(JSON.stringify([change, { ...change, before: 8_000 }]))).toBeNull();
    expect(receiptChanges(JSON.stringify([change, { ...change, id: 'd' }]))).toBeNull();
    expect([pay(null, 123), { ...buyer, dealId: null }, pay('SELLER_COMMISSION', FOREIGN), pay('BUYER_COMMISSION', -1)].map(grossReceipt)).toEqual([0, 0, 0, 0]);
  });
});

describe('dealMoney per side', () => {
  it('expects the percent of the sold price from each side, collects commission rows by purpose', () => {
    const money = dealMoney(deal(), [pay('BUYER_COMMISSION', 5_000), pay('SELLER_COMMISSION', 20_000)]);

    expect(money.buyer).toEqual({ expected: 20_000, collected: 5_000, uncollected: 15_000, status: 'PARTIAL' });
    expect(money.seller).toEqual({ expected: 20_000, collected: 20_000, uncollected: 0, status: 'PAID' });
    expect(money.uncollected).toBe(15_000);
    expect(money.status).toBe('PARTIAL');
  });

  it('takes nothing from a side at 0% with no agreed amount, and an agreed amount beats the percent', () => {
    const money = dealMoney(
      deal({ terms: { buyer: { percent: 0, agreed: null }, seller: { percent: 2.5, agreed: 15_000 } } }),
      [],
    );

    expect(money.buyer).toEqual({ expected: 0, collected: 0, uncollected: 0, status: 'NOT_DUE' });
    expect(money.seller).toEqual({ expected: 15_000, collected: 0, uncollected: 15_000, status: 'UNPAID' });
    expect(money.status).toBe('UNPAID');
  });

  it('expects nothing from a deal that fell through, and shows money already taken as overpaid', () => {
    const money = dealMoney(deal({ stage: 'FELL_THROUGH' }), [pay('BUYER_COMMISSION', 1_000)]);

    expect(money.buyer).toEqual({ expected: 0, collected: 1_000, uncollected: 0, status: 'OVERPAID' });
    expect(money.seller.status).toBe('NOT_DUE');
    expect(money.status).toBe('OVERPAID');
  });

  it('never goes below zero uncollected: overpaid is shown, not hidden', () => {
    const money = dealMoney(deal(), [pay('BUYER_COMMISSION', 25_000)]);

    expect(money.buyer).toEqual({ expected: 20_000, collected: 25_000, uncollected: 0, status: 'OVERPAID' });
  });

  it('is unpriced until a sold price or an agreed amount arrives', () => {
    const money = dealMoney(deal({ soldPrice: null }), []);

    expect(money.buyer.status).toBe('UNPRICED');
    expect(money.buyer.expected).toBeNull();
    expect(money.uncollected).toBeNull();
    expect(money.status).toBe('UNPRICED');
  });

  it('marks a side priced or paid in another currency, without guessing an EGP value', () => {
    const money = dealMoney(deal({ soldPrice: FOREIGN }), [pay('SELLER_COMMISSION', FOREIGN)]);

    expect(money.buyer).toEqual({ expected: null, collected: 0, uncollected: null, status: 'OTHER_CURRENCY' });
    expect(money.seller.status).toBe('OTHER_CURRENCY');
    expect(money.status).toBe('OTHER_CURRENCY');
  });

  it('reads an unpaid side next to one that paid all or part as partly paid', () => {
    expect(dealMoney(deal(), [pay('SELLER_COMMISSION', 20_000)]).status).toBe('PARTIAL');
    expect(dealMoney(deal(), [pay('BUYER_COMMISSION', 5_000)]).status).toBe('PARTIAL');
    expect(dealMoney(deal(), []).status).toBe('UNPAID');
  });
});

describe('dealMoney, the rest of the deal', () => {
  it('never counts a deposit as commission: it fills the deposit amount and its earliest date', () => {
    const money = dealMoney(deal(), [
      pay('DEPOSIT', 50_000, { paidAt: '2026-12-03T09:00:00.000Z' }),
      pay('DEPOSIT', 10_000, { paidAt: '2026-12-01T09:00:00.000Z' }),
    ]);

    expect(money.buyer.collected).toBe(0);
    expect(money.seller.collected).toBe(0);
    expect(money.depositAmount).toBe(60_000);
    expect(money.depositAt).toBe('2026-12-01T09:00:00.000Z');
  });

  it('derives price per m² for a sale and months to sell from the listing date', () => {
    const money = dealMoney(deal({ sizeM2: 120, listedAt: '2026-09-02T00:00:00.000Z' }), []);

    expect(money.pricePerM2).toBe(16_667);
    expect(money.monthsToSell).toBe(3);
    expect(dealMoney(deal({ sizeM2: 120, dealType: 'RENT' }), []).pricePerM2).toBeNull();
  });

  it('gives the partner its share of both sides only with a partner office, and the realtor a share of the rest', () => {
    const shares = { realtorSharePercent: 10 };

    expect(dealMoney(deal({ ...shares, partner: { percent: 50, fill: {} } }), [])).toMatchObject({ partnerShare: 20_000, realtorShare: 2_000 });
    expect(dealMoney(deal(shares), [])).toMatchObject({ partnerShare: null, realtorShare: 4_000 });
  });
});

describe('confirmed partner payouts', () => {
  const paidAt = '2026-12-02T10:00:00.000Z';
  const confirmation = { id: 'confirmed', at: paidAt, replyId: 'reply', amount: 10_000, paidAt };
  const history = { listingId: null, officeId: 'office', original: 50, copied: null, overrides: [], confirmation };
  const sale = deal({ soldPrice: 1_750_000, partner: { percent: 50, fill: {}, history } });
  const payout = pay('PARTNER_PAYOUT', 10_000, { id: confirmation.id });
  const receipt = pay('BUYER_COMMISSION', 2_000, { id: 'real-receipt' });

  it.each([
    [], [{ ...payout, amount: 15_000 }], [{ ...payout, paidAt: '2026-12-03T10:00:00Z' }],
    [pay('BUYER_COMMISSION', 10_000, { id: confirmation.id })],
    [pay('DEPOSIT', 10_000, { id: confirmation.id })],
  ].map((rows) => [rows] as const))('clears disputed balances on the scheduled pass (%j)', (rows) => {
    const before = stored(dealMoney(sale, [payout, receipt]));
    expect(before).toMatchObject({ partnerPaid: 10_000, partnerOwed: 7_500 });
    const { first, second, after } = twoRuns(sale, [...rows, receipt], before);
    expect(first.changes).toHaveLength(1);
    expect(after).toMatchObject({
      partnerPaid: null, partnerOwed: null, partnerShare: 17_500, buyer: { collected: 2_000 }, depositAmount: null,
    });
    expect(second.changes).toHaveLength(0);
  });

  it('does not turn a moved payout into a receipt on another deal', () => {
    const moved = pay('SELLER_COMMISSION', 10_000, { id: confirmation.id, dealId: 'other' });
    const plan = planDealMoney([{ ...sale, stored: EMPTY }, { ...deal({ id: 'other' }), stored: EMPTY }], [moved]);
    expect(plan.changes.map(({ value }) => value.seller.collected)).toEqual([0, 0]);
    expect(plan.changes[0].value.partnerOwed).toBeNull();
  });
});

describe('planDealMoney', () => {
  it('writes a deal once, then nothing on the next run', () => {
    const { first, second } = twoRuns(deal(), [pay('BUYER_COMMISSION', 5_000)]);

    expect(first.changes).toHaveLength(1);
    expect(second.changes).toEqual([]);
  });

  it('leaves a deal alone when it already holds what it would write', () => {
    const value = dealMoney(deal(), []);

    expect(planDealMoney([{ ...deal(), stored: stored(value) }], []).changes).toEqual([]);
  });

  it('fills a deal created empty (1% each side) once its sold price arrives', () => {
    const empty = deal({ stage: 'AGREED', soldPrice: null });
    const before = twoRuns(empty, []);
    expect(before.after).toMatchObject({ status: 'UNPRICED', buyer: { status: 'UNPRICED' } });

    const priced = twoRuns({ ...empty, soldPrice: 1_500_000 }, [], before.after as StoredMoney);
    expect(priced.first.changes[0].value.buyer).toEqual({ expected: 15_000, collected: 0, uncollected: 15_000, status: 'UNPAID' });
    expect(priced.second.changes).toEqual([]);
  });

  it('drops a payment from collected once it leaves the live rows (trashed), and brings it back on restore', () => {
    const paid = twoRuns(deal(), [pay('BUYER_COMMISSION', 5_000)]);
    const trashed = planDealMoney([{ ...deal(), stored: paid.after as StoredMoney }], []);
    expect(trashed.changes[0].value.buyer.collected).toBe(0);

    const restored = planDealMoney([{ ...deal(), stored: trashed.changes[0].value }], [pay('BUYER_COMMISSION', 5_000)]);
    expect(restored.changes[0].value.buyer.collected).toBe(5_000);
  });

  it('moves the amount with a payment moved to another deal or switched to the other side', () => {
    const deals = [deal({ id: 'a' }), deal({ id: 'b' })].map((d) => ({ ...d, stored: EMPTY }));
    const moved = planDealMoney(deals, [pay('SELLER_COMMISSION', 5_000, { dealId: 'b' })]);
    const byId = Object.fromEntries(moved.changes.map((c) => [c.id, c.value]));

    expect(byId.a.seller.collected).toBe(0);
    expect(byId.b.seller.collected).toBe(5_000);
    expect(byId.b.buyer.collected).toBe(0);
  });

  it('counts nowhere a payment with no purpose, no live deal, nothing positive or another currency, and says so', () => {
    const { changes, skipped } = planDealMoney(
      [{ ...deal(), stored: EMPTY }],
      [
        pay(null, 5_000),
        pay('BUYER_COMMISSION', 5_000, { dealId: null }),
        pay('BUYER_COMMISSION', 5_000, { dealId: 'trashed-deal' }),
        pay('BUYER_COMMISSION', 0),
        pay('BUYER_COMMISSION', null),
        pay('DEPOSIT', FOREIGN),
      ],
    );

    expect(skipped).toEqual({ noPurpose: 1, notPositive: 2, foreign: 1, noDeal: 2 });
    expect(changes[0].value.buyer.collected).toBe(0);
    expect(changes[0].value.depositAmount).toBeNull();
  });

  it('puts back a derived amount someone changed to another currency', () => {
    const value = dealMoney(deal(), []);
    const edited: StoredMoney = { ...value, buyer: { ...value.buyer, expected: FOREIGN } };

    expect(planDealMoney([{ ...deal(), stored: edited }], []).changes).toHaveLength(1);
  });

  it('compares a deposit date in any ISO spelling as the same instant', () => {
    const payments = [pay('DEPOSIT', 1_000)];
    const value = dealMoney(deal(), payments);

    expect(planDealMoney([{ ...deal(), stored: { ...value, depositAt: '2026-12-02T10:00:00Z' } }], payments).changes).toEqual([]);
  });
});

describe('splits (#73, #71)', () => {
  const share = (over: Partial<ShareRow> = {}): ShareRow => ({
    id: 's',
    name: null,
    listingId: 'l',
    officeId: 'o',
    sharePercent: 40,
    sharedAt: '2026-11-01T00:00:00.000Z',
    listingName: 'شقة',
    officeName: 'مكتب النور',
    ...over,
  });

  const sale = {
    listingId: 'l',
    partnerOfficeId: 'o',
    agreedAt: deal().agreedAt,
    updatedAt: '2026-12-02T00:00:00.000Z',
    partnerSharePercent: null,
    partnerTermsHistory: null,
  };

  it("fills an empty partner percent from the split agreed when the listing was shared, and pays the partner's share from it", () => {
    const money = dealMoney(deal({ partner: partnerTerms(sale, [share()]) }), []);

    expect(money.fill).toMatchObject({ partnerSharePercent: 40, partnerTermsHistory: expect.any(String) });
    expect(money.partnerShare).toBe(16_000);
    expect(money.partnerOwed).toBe(16_000);
  });

  it("keeps the deal's own percents over the agreed split and the realtor's usual share", () => {
    const money = dealMoney(
      deal({ partner: partnerTerms({ ...sale, partnerSharePercent: 25 }, [share()]), realtorSharePercent: 10, realtorDefaultPercent: 30 }),
      [],
    );

    expect(JSON.parse(money.fill.partnerTermsHistory!)).toMatchObject({ copied: null, original: 25 });
    expect(money.fill.partnerSharePercent).toBeUndefined();
    expect(money.fill.realtorSharePercent).toBeUndefined();
    expect(money.partnerShare).toBe(10_000);
    expect(money.realtorShare).toBe(3_000);
  });

  it("fills an empty realtor percent from the realtor's usual share, of what stays after the partner", () => {
    const money = dealMoney(deal({ partner: { percent: 50, fill: {} }, realtorDefaultPercent: 30 }), []);

    expect(money.fill).toEqual({ realtorSharePercent: 30 });
    expect(money.realtorShare).toBe(6_000);
  });

  it('ignores an agreed split when the deal has no partner office', () => {
    const terms = partnerTerms({ ...sale, partnerOfficeId: null }, [share()]);
    expect(terms.eligible).toBeNull();
    const money = dealMoney(deal(), []);

    expect(money.fill).toEqual({});
    expect(money.partnerShare).toBeNull();
  });

  it('counts partner payouts against the partner share, never as commission collected', () => {
    const money = dealMoney(deal({ partner: { percent: 50, fill: {} } }), [
      pay('PARTNER_PAYOUT', 5_000),
      pay('PARTNER_PAYOUT', 25_000),
      pay('PARTNER_PAYOUT', 0),
    ]);

    expect(money.partnerPaid).toBe(30_000);
    expect(money.partnerOwed).toBe(0);
    expect(money.buyer.collected).toBe(0);
    expect(money.seller.collected).toBe(0);
  });

  it('leaves what we owe the partner unknown when a payout is in another currency', () => {
    const money = dealMoney(deal({ partner: { percent: 50, fill: {} } }), [pay('PARTNER_PAYOUT', 5_000), pay('PARTNER_PAYOUT', FOREIGN)]);

    expect(money.partnerPaid).toBe(5_000);
    expect(money.partnerOwed).toBeNull();
  });

  it('writes a fill once: the run after it, with the percent stored, writes nothing', () => {
    const input = deal({ partner: partnerTerms(sale, [share()]), realtorDefaultPercent: 30 });
    const first = planDealMoney([{ ...input, stored: EMPTY }], []);
    expect(first.changes[0]!.value.fill).toMatchObject({ partnerSharePercent: 40, realtorSharePercent: 30 });

    const filled = { ...input, partner: partnerTerms({ ...sale, ...first.changes[0]!.value.fill }, []), realtorSharePercent: 30 };
    const second = planDealMoney([{ ...filled, stored: stored(first.changes[0]!.value) }], []);
    expect(second.changes).toEqual([]);
  });

  it('initializes blank text on both new and upgraded deals without inventing legacy provenance', () => {
    const fresh = { ...sale, partnerTermsHistory: '' };
    expect(partnerTerms(fresh, [share()])).toMatchObject({ percent: 40, history: { copied: { id: 's' } } });
    const upgraded = { ...fresh, partnerSharePercent: 50 };
    const terms = partnerTerms(upgraded, [share()]);
    expect(terms).toMatchObject({ percent: 50, history: { copied: null }, prospective: { sharePercent: 40 } });
    expect(partnerTerms({ ...upgraded, ...terms.fill }, []).fill).toEqual({});
    expect(partnerTerms({ ...fresh, partnerTermsHistory: '{' }, [share()])).toMatchObject({ issue: 'invalid', fill: {} });
  });

  it('takes the newest split per listing and office as of the deal date', () => {
    const shares = [
      share({ id: 'a', sharePercent: 50, sharedAt: '2026-10-01T00:00:00.000Z' }),
      share({ id: 'b', sharePercent: 30, sharedAt: '2026-11-15T00:00:00.000Z' }),
      share({ id: 'c', officeId: 'other', sharePercent: 20 }),
      share({ id: 'd', listingId: null }),
      share({ id: 'e', listingId: 'unset', sharePercent: 30, sharedAt: '2026-10-01T00:00:00.000Z' }),
      share({ id: 'f', listingId: 'unset', sharePercent: null, sharedAt: '2026-11-01T00:00:00.000Z' }),
      share({ id: 'g', sharePercent: 70, sharedAt: '2026-12-04T00:00:00.000Z' }),
    ];

    expect(partnerTerms(sale, shares)).toMatchObject({ percent: 30, eligible: { id: 'b' }, prospective: { id: 'g' } });
    expect(partnerTerms({ ...sale, partnerOfficeId: 'other' }, shares).percent).toBe(20);
    expect(partnerTerms({ ...sale, listingId: 'unset' }, shares)).toMatchObject({ percent: null, issue: 'missing', fill: {} });
  });

  it('settles only the saved share and keeps payouts separate from partial receipts and internal shares', () => {
    const original = share({ sharePercent: 50, sharedAt: sale.agreedAt });
    const copied = partnerTerms(sale, [original]);
    const newer = share({ id: 'later', sharePercent: 60, sharedAt: sale.updatedAt });
    const saved = { ...sale, ...copied.fill };
    const terms = partnerTerms(saved, [newer]);
    expect(terms.history?.copied).toEqual({ id: 's', sharedAt: sale.agreedAt, sharePercent: 50 });
    expect(terms.prospective?.sharePercent).toBe(60);
    const input = deal({ soldPrice: 1_750_000, partner: terms, realtorSharePercent: 10 });
    const payments = [pay('BUYER_COMMISSION', 12_000), pay('PARTNER_PAYOUT', 10_000)];
    const result = dealMoney(input, payments);
    expect(commissionTotals(result)).toEqual({ expected: 35_000, collected: 12_000, outstanding: 23_000 });
    expect(result).toMatchObject({ partnerShare: 17_500, partnerPaid: 10_000, partnerOwed: 7_500, realtorShare: 1_750 });

    const change = { id: 'override', at: sale.updatedAt, percent: 40, reason: 'Corrected agreement' };
    const amended = overridePartner(terms.history!, change)!;
    expect(overridePartner(amended, { ...change, at: '2026-12-03' })).toEqual(amended);
    expect(overridePartner(amended, { ...change, percent: 31 })).toBeNull();
    expect(overridePartner(amended, { ...change, id: 'bad', reason: ' ' })).toBeNull();
    const changed = { ...saved, partnerSharePercent: 40, partnerTermsHistory: JSON.stringify(amended) };
    const partner = partnerTerms(changed, [newer]);
    expect(partner).toMatchObject({ history: { copied: terms.history?.copied, overrides: [change] }, percent: 40, fill: {} });
    expect(dealMoney({ ...input, partner }, payments)).toMatchObject({ partnerShare: 14_000, partnerOwed: 4_000, realtorShare: 2_100 });
  });

  it('retains direct deal edits and restores the saved percentage if cleared, even after the source changes', () => {
    const saved = { ...sale, ...partnerTerms(sale, [share()]).fill, partnerSharePercent: 25 };
    const edit = partnerTerms(saved, []);
    expect(edit.history?.overrides).toEqual([{ id: 'field-' + sale.updatedAt, at: sale.updatedAt, percent: 25, reason: 'deal-field' }]);
    const cleared = { ...saved, ...edit.fill, partnerSharePercent: null };
    expect(partnerTerms(cleared, [share({ sharePercent: 70 })]).fill).toEqual({ partnerSharePercent: 25 });
    expect(partnerTerms({ ...saved, partnerOfficeId: 'other' }, [share()])).toMatchObject({ issue: 'invalid', percent: null, fill: {} });
  });

  it('withholds both shares for tied, invalid or missing agreements, and distinguishes a real zero', () => {
    const tied = [share(), share({ id: 'other', sharePercent: 20 })];
    for (const rows of [tied, [...tied].reverse()]) {
      const partner = partnerTerms(sale, rows);
      expect(partner).toMatchObject({ issue: 'ambiguous', percent: null, fill: {} });
      expect(dealMoney(deal({ partner, realtorSharePercent: 10 }), [])).toMatchObject({ partnerShare: null, partnerOwed: null, realtorShare: null });
    }
    expect(partnerTerms(sale, [share({ sharedAt: sale.updatedAt })]).issue).toBe('missing');
    expect(partnerTerms(sale, [share({ sharePercent: 101 })]).issue).toBe('invalid');
    expect(partnerTerms({ ...sale, partnerTermsHistory: '{' }, [share()])).toMatchObject({ issue: 'invalid', fill: {} });
    const zero = partnerTerms(sale, [share({ sharePercent: 0 })]);
    expect(dealMoney(deal({ partner: zero, realtorSharePercent: 10 }), [])).toMatchObject({ partnerShare: 0, partnerOwed: 0, realtorShare: 4_000 });
  });

  it('names a share once its office and listing are set, and keeps a typed name', () => {
    expect(
      shareNames([share(), share({ id: 'typed', name: 'اتفاق قديم' }), share({ id: 'new', officeName: null, officeId: null })]),
    ).toEqual([{ id: 's', value: 'مكتب النور ← شقة' }]);
  });
});
