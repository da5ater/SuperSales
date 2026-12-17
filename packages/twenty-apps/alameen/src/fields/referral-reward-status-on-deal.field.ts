import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { DEAL, DEAL_B67 } from 'src/ids';

// Empty means the deal owes no reward.
export default defineField({
  universalIdentifier: DEAL_B67.referralRewardStatus,
  objectUniversalIdentifier: DEAL.object,
  type: FieldType.SELECT,
  name: 'referralRewardStatus',
  label: 'المكافأة',
  description: 'فاضي يعني الصفقة مفيهاش مكافأة. مثال: لسه ما اتدفعتش',
  icon: 'IconGift',
  isNullable: true,
  defaultValue: null,
  options: options(DEAL_B67.referralRewardStatus, [
    ['OWED', 'لسه ما اتدفعتش', 'orange'],
    ['PAID', 'اتدفعت', 'green'],
  ]),
});
