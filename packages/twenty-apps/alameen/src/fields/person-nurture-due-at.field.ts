import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B68 } from 'src/ids';

// When the person is due for the monthly message (#68): the last contact (or the day they were added) plus
// NURTURE_DAYS. Stored as a date so the view's "in the past" filter stays right every day with no nightly rewrite.
export default defineField({
  universalIdentifier: PERSON_B68.nurtureDueAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE_TIME,
  name: 'nurtureDueAt',
  label: 'نكلمه من',
  description: 'آخر تواصل + عدد أيام المتابعة (NURTURE_DAYS في الإعدادات). مثال: ٢٠ ديسمبر',
  icon: 'IconCalendarDue',
  isNullable: true,
  defaultValue: null,
});
