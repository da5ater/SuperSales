import { describe, expect, it } from 'vitest';

import { egpMoney } from 'src/jobs/api';
import { collectionPeriods, type CollectionDeal } from 'src/jobs/collection-gap';
import { commissionMoney } from 'src/jobs/commission';
import { type Purpose } from 'src/jobs/deal-money';
import { cairoMonth } from 'src/jobs/monthly-target';

const month = cairoMonth(new Date('2026-12-10T18:00:00Z'));
const access = { canEditDue: true, canEditFollowUp: true };
const deal = (id: string, due: string | null): CollectionDeal => ({
  id, name: id, stage: 'CLOSED', agreedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z',
  collectionDueDate: due, collectionFollowUpDate: null, buyerExpected: egpMoney(10_000), sellerExpected: egpMoney(0),
});
const payment = (dealId: string, amount: number, paidAt: string, purpose: Purpose = 'BUYER_COMMISSION') =>
  ({ id: `${dealId}-${purpose}-${paidAt}`, dealId, amount, paidAt, purpose });

describe('collection evidence', () => {
  it('reconciles five agreements and changes only the corrected balance and its timing', () => {
    const deals = [
      deal('one', null), deal('two', null), deal('paid', '2026-12-04'),
      deal('next', '2027-01-03'), deal('partial', '2026-12-05'),
    ];
    const late = payment('paid', 10_000, '2026-12-04T22:00:00Z');
    const initial = payment('partial', 2_000, '2026-12-05T21:59:59Z');
    const payments = [
      late, initial, payment('one', 30_000, initial.paidAt, 'DEPOSIT'),
      payment('partial', 1_000, initial.paidAt, 'PARTNER_PAYOUT'),
    ];
    const [period] = collectionPeriods(month, deals, payments, access);
    expect(period).toMatchObject({
      expected: 50_000, collected: 12_000, outstanding: 38_000, unknown: 20_000, upcoming: 10_000,
      paidLate: 10_000, overdue: 8_000, dueToday: 0,
    });
    expect(period.rows.map((row) => row.status)).toEqual(['unknown', 'unknown', 'settled', 'upcoming', 'overdue']);
    expect(period.rows[2].receipts).toEqual([{ id: late.id, paidAt: late.paidAt, amount: 10_000, late: true }]);
    expect(period.rows[4].receipts).toEqual([{ id: initial.id, paidAt: initial.paidAt, amount: 2_000, late: false }]);

    deals[0].collectionDueDate = '2027-01-05';
    const [corrected] = collectionPeriods(month, deals, payments, access);
    expect(corrected).toMatchObject({ unknown: 10_000, upcoming: 20_000, outstanding: 38_000, collected: 12_000 });
    expect(corrected.rows.slice(1)).toEqual(period.rows.slice(1));

    const [adjusted] = collectionPeriods(month, deals, [{ ...late, amount: 7_000 }, initial], access);
    expect(adjusted).toMatchObject({ paidLate: 7_000, overdue: 11_000, collected: 9_000 });
    expect(adjusted.rows[2].receipts[0]).toMatchObject({ paidAt: late.paidAt, amount: 7_000, late: true });
    expect(adjusted.rows[4]).toEqual(period.rows[4]);
  });

  it('uses the same Cairo agreement cohort across a year change and distinguishes due today from overdue', () => {
    const prior = { ...deal('prior', '2026-12-10'), agreedAt: '2026-11-30T21:59:59Z' };
    const current = { ...deal('current', '2026-12-32'), agreedAt: '2026-11-30T22:00:00Z' };
    const deals = [prior, current, { ...deal('failed', null), stage: 'FELL_THROUGH' }, { ...deal('missing', null), agreedAt: null }];
    const [dec, nov] = collectionPeriods(month, deals, [], access);
    expect(dec).toMatchObject({ month: '2026-12', unknown: 10_000, rows: [{ id: 'current', dueDate: null }] });
    expect(nov).toMatchObject({ month: '2026-11', dueToday: 10_000, overdue: 0, rows: [{ id: 'prior' }] });
    const [jan, again] = collectionPeriods(cairoMonth(new Date(month.end)), deals, [], access);
    expect(jan.rows).toEqual([]);
    expect(again).toEqual(dec);
  });

  it('keeps an older balance reachable without shifting it into the current month', () => {
    const old = { ...deal('old', '2024-02-02'), agreedAt: '2024-01-20T10:00:00Z' };
    const paid = payment('old', 200, '2024-01-22T10:00:00Z');
    const [current, previous, original] = collectionPeriods(month, [old], [paid], access);
    expect([current.outstanding, previous.outstanding]).toEqual([0, 0]);
    expect(original).toMatchObject({ month: '2024-01', overdue: 9_800, collected: 200 });
  });

  it('matches commission board rounding per side without applying a buyer overpayment to the seller', () => {
    const row = { ...deal('both', null), sellerExpected: egpMoney(500) };
    const receipts = [
      payment('both', 10_500, '2026-12-02'), payment('both', 0.3, '2026-12-03', 'SELLER_COMMISSION'),
      payment('both', 0.3, '2026-12-04', 'SELLER_COMMISSION'),
    ];
    const commission = commissionMoney({
      stage: 'CLOSED', soldPrice: null, terms: { buyer: { percent: 0, agreed: 10_000 }, seller: { percent: 0, agreed: 500 } },
    }, receipts);
    const [period] = collectionPeriods(month, [row], receipts, access);
    expect(period.outstanding).toBe(commission.uncollected);
    expect(period.unknown).toBe(499);
    expect(period.collected).toBeCloseTo(10_500.6);
  });

  it('excludes unpriced and foreign amounts from known EGP balances', () => {
    const row = { ...deal('missing', '2026-12-03'), buyerExpected: null, sellerExpected: { amountMicros: 500_000_000, currencyCode: 'USD' } };
    expect(collectionPeriods(month, [row], [], access)[0]).toMatchObject({ expected: 0, outstanding: 0, overdue: 0 });
  });
});
