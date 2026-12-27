import {
  isDirectMoneyEdit,
  nativePaymentCondition,
} from 'src/engine/api/common/common-query-runners/utils/is-direct-money-edit.util';
import { CommonQueryNames } from 'src/engine/api/common/types/common-query-args.type';

const deal = {
  universalIdentifier: '6800be23-f5da-5577-ad6b-eaf9d2a6a254',
  applicationId: 'office',
};
const payment = {
  universalIdentifier: '2dc5e298-2422-5b5d-9224-093e2d903852',
  applicationId: 'office',
};

describe('native financial edits', () => {
  it.each([
    'partnerTermsHistory',
    'referralRewardStatus',
    'referrerId',
    'buyerCollected',
    'partnerOwedAmount',
  ])('blocks stale writes to %s but allows the owning app', (field) => {
    const args = { id: 'sale', data: { [field]: null } };
    expect(
      isDirectMoneyEdit(deal, undefined, CommonQueryNames.UPDATE_ONE, args),
    ).toBe(true);
    expect(
      isDirectMoneyEdit(deal, 'other', CommonQueryNames.UPDATE_ONE, args),
    ).toBe(true);
    expect(
      isDirectMoneyEdit(deal, 'office', CommonQueryNames.UPDATE_ONE, args),
    ).toBe(false);
  });

  it('keeps buyer corrections and due dates editable', () => {
    expect(
      isDirectMoneyEdit(deal, undefined, CommonQueryNames.UPDATE_MANY, {
        data: { buyerId: 'buyer', collectionDueDate: null },
      }),
    ).toBe(false);
  });

  it('permits native payment entry and protects posted amounts and history', () => {
    expect(
      isDirectMoneyEdit(payment, undefined, CommonQueryNames.CREATE_ONE, {
        data: { dealId: 'sale' },
      }),
    ).toBe(false);
    expect(
      isDirectMoneyEdit(payment, undefined, CommonQueryNames.CREATE_MANY, {
        data: [{ name: 'test' }, { receiptHistory: null }],
      }),
    ).toBe(true);
    expect(
      isDirectMoneyEdit(payment, undefined, CommonQueryNames.CREATE_ONE, {
        data: { amount: 2 },
        upsert: true,
      }),
    ).toBe(true);
  });

  it('only guards the upgraded workspace and preserves native date entry', () => {
    const fields = { '72330ed6-4a33-5863-adfc-6d1971142685': {} };
    const amount = { amount: { amountMicros: 2000000 } };
    expect(
      nativePaymentCondition(payment, undefined, amount, {}),
    ).toBeUndefined();
    expect(
      nativePaymentCondition(payment, undefined, amount, fields),
    ).toContain(`"purpose" NOT IN ('BUYER_COMMISSION', 'SELLER_COMMISSION')`);
    expect(
      nativePaymentCondition(
        payment,
        undefined,
        { paidAt: '2026-12-07' },
        fields,
      ),
    ).toBe('"receiptHistory" IS NULL');
    expect(
      nativePaymentCondition(payment, undefined, { notes: 'note' }, fields),
    ).toBeUndefined();
    expect(
      nativePaymentCondition(deal, undefined, amount, fields),
    ).toBeUndefined();
    expect(
      nativePaymentCondition(payment, 'office', amount, fields),
    ).toBeUndefined();
  });
});
