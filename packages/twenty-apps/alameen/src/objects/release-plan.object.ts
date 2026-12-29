import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable } from 'src/fields';
import { RELEASE_PLAN } from 'src/ids';

const F = RELEASE_PLAN.field;

export default defineObject({
  universalIdentifier: RELEASE_PLAN.object,
  nameSingular: 'releasePlan',
  namePlural: 'releasePlans',
  labelSingular: 'خطة نشر',
  labelPlural: 'خطط النشر',
  description: 'الخطة اللي المكتب وافق عليها من الهدف الشهري',
  icon: 'IconCalendar',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الشهر', 'IconCalendar', 'شهر الخطة بتوقيت القاهرة. مثال: 2026-12'),
    nullable(F.version, 'version', FieldType.TEXT, 'مدخلات الخطة', 'IconFileText', 'الهدف والافتراضات وقت الموافقة، عدّلها من الهدف الشهري. مثال: عدد الفيديوهات في التصويرة'),
    ...arabicDefaultFields(F),
  ],
});
