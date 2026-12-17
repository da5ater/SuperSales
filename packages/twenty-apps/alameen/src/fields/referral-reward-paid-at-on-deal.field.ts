import { defineField, FieldType } from 'twenty-sdk/define';

import { DEAL, DEAL_B67 } from 'src/ids';

export default defineField({
  universalIdentifier: DEAL_B67.referralRewardPaidAt,
  objectUniversalIdentifier: DEAL.object,
  type: FieldType.DATE_TIME,
  name: 'referralRewardPaidAt',
  label: 'المكافأة اتدفعت يوم',
  description: 'اليوم اللي المكافأة اتدفعت فيه. مثال: ٢٠ ديسمبر',
  icon: 'IconCalendarDollar',
  isNullable: true,
  defaultValue: null,
});
