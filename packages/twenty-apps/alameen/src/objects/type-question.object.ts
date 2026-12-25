import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable } from 'src/fields';
import { TYPE_QUESTION } from 'src/ids';

const F = TYPE_QUESTION.field;

export default defineObject({
  universalIdentifier: TYPE_QUESTION.object,
  nameSingular: 'typeQuestion',
  namePlural: 'typeQuestions',
  labelSingular: 'سؤال نوع العقار',
  labelPlural: 'أسئلة أنواع العقارات',
  description: 'مراجعة أسئلة المكتب المبنية على اعتراضات متكررة',
  icon: 'IconHelp',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'التفصيلة', 'IconAbc', 'التفصيلة اللي اتكررت في الاعتراضات. مثال: عرض المدخل'),
    nullable(F.questionScope, 'questionScope', FieldType.TEXT, 'النطاق', 'IconHome', 'نوع العقار للسؤال أو رقم العقار لإجابته. مثال: محل'),
    nullable(F.reviewState, 'reviewState', FieldType.TEXT, 'سجل المراجعة', 'IconHistory', 'الأمثلة والقرار أو إجابة العقار، بتتسجل من العرض. مثال: موافقة على سؤال عرض المدخل'),
    ...arabicDefaultFields(F),
  ],
});
