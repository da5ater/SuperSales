import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING_QUESTION } from 'src/ids';

export default defineField({
  universalIdentifier: LISTING_QUESTION.field.answerApproval,
  objectUniversalIdentifier: LISTING_QUESTION.object,
  type: FieldType.TEXT,
  name: 'answerApproval',
  label: 'اعتماد الإجابة',
  description: 'إذن محدد للعرض ومدة الإجابة. مثال: اعتماد لمدة ٧ أيام.',
  icon: 'IconMessage',
  isNullable: true,
  defaultValue: null,
});
