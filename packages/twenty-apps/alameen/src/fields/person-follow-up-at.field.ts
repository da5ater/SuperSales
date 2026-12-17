import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';

// The next time to contact the lead (#56). A person sets and moves it; nothing clears it, and اليوم lists it
// once it is due unless the lead is lost.
export default defineField({
  universalIdentifier: PERSON.followUpAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE_TIME,
  name: 'followUpAt',
  label: 'المتابعة الجاية',
  description: 'الميعاد اللي نكلمه فيه تاني. مثال: ٢٠ ديسمبر',
  icon: 'IconCalendarDue',
  isNullable: true,
  defaultValue: null,
});
