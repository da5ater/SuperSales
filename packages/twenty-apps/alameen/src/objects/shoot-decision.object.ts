import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable } from 'src/fields';
import { SHOOT_DECISION } from 'src/ids';

const F = SHOOT_DECISION.field;

export default defineObject({
  universalIdentifier: SHOOT_DECISION.object,
  nameSingular: 'shootDecision',
  namePlural: 'shootDecisions',
  labelSingular: 'قرار تصوير',
  labelPlural: 'قرارات التصوير',
  description: 'اقتراح التصوير ونتيجة التجربة',
  icon: 'IconMovie',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'العرض', 'IconMovie', 'العرض المقترح. مثال: شقة وسط البلد'),
    nullable(F.version, 'version', FieldType.TEXT, 'تفاصيل القرار', 'IconFileText', 'السبب وفترة القياس من التسويق. مثال: تجربة افتتاحية جديدة'),
    ...arabicDefaultFields(F),
  ],
});
