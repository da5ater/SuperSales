import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { DEAL, DEAL_B67, uid } from 'src/ids';
import { columns, withSum } from 'src/views/columns';

const F = DEAL.field;
const KEY = 'view.deals.referralOwed';

// Referral rewards we still owe, with who brought the deal; the footer sums what we owe.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'مكافآت ترشيح لسه ما اتدفعتش',
  objectUniversalIdentifier: DEAL.object,
  type: ViewType.TABLE,
  icon: 'IconGift',
  position: 3,
  fields: withSum(
    columns(KEY, [F.name, DEAL_B67.referrer, DEAL_B67.referralReward, DEAL_B67.referralRewardStatus, F.stage, F.agreedAt]),
    [DEAL_B67.referralReward],
  ),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.${DEAL_B67.referralRewardStatus}`),
      fieldMetadataUniversalIdentifier: DEAL_B67.referralRewardStatus,
      operand: ViewFilterOperand.IS,
      value: ['OWED'],
    },
  ],
});
