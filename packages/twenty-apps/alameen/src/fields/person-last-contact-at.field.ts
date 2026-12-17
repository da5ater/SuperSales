import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B68 } from 'src/ids';

// The last time we talked (#68): a call that was answered, a question they asked, or a deal agreed with them.
// Written by the nurture job for owners and past clients only.
export default defineField({
  universalIdentifier: PERSON_B68.lastContactAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE_TIME,
  name: 'lastContactAt',
  label: 'آخر تواصل',
  description: 'آخر مكالمة اتردّ عليها أو سؤال سأله أو صفقة اتفقنا عليها. فاضي: محدش كلمه لسه. مثال: ١٠ ديسمبر',
  icon: 'IconPhoneCheck',
  isNullable: true,
  defaultValue: null,
});
