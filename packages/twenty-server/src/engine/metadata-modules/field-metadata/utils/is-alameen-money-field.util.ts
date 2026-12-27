import { v5 } from 'uuid';

import { ALAMEEN_APP_ID } from 'src/engine/core-modules/logic-function/logic-function-executor/alameen-money.constants';

const deal = [
  'referrer',
  'referralReward',
  'referralRewardStatus',
  'referralRewardPaidAt',
  'referralRewardTerms',
  'referralAgreementRevision',
  'partnerTermsHistory',
  'partnerShareAmount',
  'partnerPaidAmount',
  'partnerOwedAmount',
  'realtorShareAmount',
  'buyerExpected',
  'buyerCollected',
  'buyerUncollected',
  'buyerCollection',
  'sellerExpected',
  'sellerCollected',
  'sellerUncollected',
  'sellerCollection',
  'commissionUncollected',
  'commissionCollection',
  'depositAmount',
  'depositAt',
];
export const DEAL_PAYMENT_ID = v5('dealPayment', ALAMEEN_APP_ID);
export const RECEIPT_HISTORY_ID = v5(
  'dealPayment.receiptHistory',
  ALAMEEN_APP_ID,
);

const moneyFields = new Set(
  [
    'person.referredDeals',
    ...deal.map((field) => 'deal.' + field),
    'dealPayment.receiptHistory',
  ].map((key) => v5(key, ALAMEEN_APP_ID)),
);

export const isAlameenMoneyField = (universalIdentifier: string) =>
  moneyFields.has(universalIdentifier);

export const protectedMoneyInputs = new Map([
  [v5('deal', ALAMEEN_APP_ID), new Set([...deal, 'referrerId', 'payments'])],
  [DEAL_PAYMENT_ID, new Set(['receiptHistory'])],
]);
