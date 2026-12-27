import { defineField, FieldType } from 'twenty-sdk/define';

import { nullable } from 'src/fields';
import { DEAL, DEAL_B67 } from 'src/ids';

export default defineField({
  ...nullable(DEAL_B67.referralRewardTerms, 'referralRewardTerms', FieldType.TEXT,
    'شروط المكافأة', 'IconFileText', 'الاتفاق على مكافأة الترشيح. مثال: ٥٬٠٠٠ جنيه بعد توقيع العقد'),
  objectUniversalIdentifier: DEAL.object,
});
