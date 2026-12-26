import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { DEAL, DEAL_B67, uid } from 'src/ids';
import { REFERRAL_SALE_STAGES } from 'src/jobs/referral';
import { columns, withSum } from 'src/views/columns';

const F = DEAL.field;
const R = DEAL_B67;
const KEY = 'view.deals.referralOwed';

const filter = (field: string, operand: ViewFilterOperand, value: string | string[], subFieldName?: string) => ({
  universalIdentifier: uid(`${KEY}.filter.${field}${subFieldName ? `.${subFieldName}` : ''}`),
  fieldMetadataUniversalIdentifier: field,
  operand,
  value,
  subFieldName,
});

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'مكافآت ترشيح لسه ما اتدفعتش',
  objectUniversalIdentifier: DEAL.object,
  type: ViewType.TABLE,
  icon: 'IconGift',
  position: 3,
  fields: withSum(
    columns(KEY, [F.name, R.referrer, R.referralReward, R.referralRewardStatus, F.stage, F.agreedAt, R.referralRewardTerms, F.buyer]),
    [R.referralReward],
  ),
  filters: [
    filter(R.referralRewardStatus, ViewFilterOperand.IS, ['OWED']),
    filter(R.referralAgreementRevision, ViewFilterOperand.IS_NOT_EMPTY, ''),
    filter(R.referralRewardTerms, ViewFilterOperand.IS_NOT_EMPTY, ''),
    filter(R.referralRewardPaidAt, ViewFilterOperand.IS_EMPTY, ''),
    filter(R.referrer, ViewFilterOperand.IS_NOT_EMPTY, ''),
    filter(F.buyer, ViewFilterOperand.IS_NOT_EMPTY, ''),
    filter(R.referralReward, ViewFilterOperand.GREATER_THAN_OR_EQUAL, '1'),
    filter(R.referralReward, ViewFilterOperand.IS, ['EGP'], 'currencyCode'),
    filter(F.dealType, ViewFilterOperand.IS, ['SALE']),
    filter(F.stage, ViewFilterOperand.IS, [...REFERRAL_SALE_STAGES]),
  ],
});
