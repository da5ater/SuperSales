import { defineField, FieldType } from 'twenty-sdk/define';

import { nullable } from 'src/fields';
import { DEAL, DEAL_B67 } from 'src/ids';

export default defineField({
  ...nullable(DEAL_B67.referralAgreementRevision, 'referralAgreementRevision', FieldType.TEXT,
    'نسخة اتفاق المكافأة', 'IconFileCheck', 'مرجع الاتفاق المؤكد على مكافأة الترشيح. مثال: نسخة التأكيد قبل تسجيل الدفع'),
  objectUniversalIdentifier: DEAL.object,
});
