import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable } from 'src/fields';
import { FACEBOOK_CONSENT } from 'src/ids';

const F = FACEBOOK_CONSENT.field;

export default defineObject({
  universalIdentifier: FACEBOOK_CONSENT.object,
  nameSingular: 'facebookConsent',
  namePlural: 'facebookConsents',
  labelSingular: 'طلب ربط فيسبوك',
  labelPlural: 'طلبات ربط فيسبوك',
  description: 'طلب مؤقت لربط صفحة المكتب بحساب فيسبوك',
  icon: 'IconLock',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc', 'اسم الطلب بيتكتب تلقائيًا. مثال: ربط صفحة المكتب'),
    nullable(F.sealedConsent, 'sealedConsent', FieldType.TEXT, 'بيانات مشفّرة', 'IconLock', 'بيانات الطلب المؤقت، سيبها زي ما هي. مثال: فاضية بعد التوصيل'),
    ...arabicDefaultFields(F),
  ],
});
