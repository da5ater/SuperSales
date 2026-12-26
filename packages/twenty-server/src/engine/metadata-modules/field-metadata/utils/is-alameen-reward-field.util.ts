import { v5 } from 'uuid';

const ALAMEEN = '723f1765-8d4f-4f03-b568-12cbc34d2d2c';

const rewardFields = new Set(
  [
    'deal.referrer',
    'person.referredDeals',
    'deal.referralReward',
    'deal.referralRewardStatus',
    'deal.referralRewardPaidAt',
    'deal.referralRewardTerms',
    'deal.referralAgreementRevision',
  ].map((key) => v5(key, ALAMEEN)),
);

export const isAlameenRewardField = (universalIdentifier: string) =>
  rewardFields.has(universalIdentifier);
