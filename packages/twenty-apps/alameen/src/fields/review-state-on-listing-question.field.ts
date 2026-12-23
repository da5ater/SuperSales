import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING_QUESTION } from 'src/ids';

export default defineField({
  universalIdentifier: LISTING_QUESTION.field.reviewState,
  objectUniversalIdentifier: LISTING_QUESTION.object,
  type: FieldType.TEXT,
  name: 'reviewState',
  label: 'مراجعة السؤال',
  description: 'متابعات داخلية ومصدر الإجابة. مثال: بانتظار رد المالك.',
  icon: 'IconMessage',
  isNullable: true,
  defaultValue: null,
});
