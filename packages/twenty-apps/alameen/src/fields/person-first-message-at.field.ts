import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B6C } from 'src/ids';

// When the lead first wrote to us (#61): the start of the 5-minute reply promise. A person sets it (Vivia
// later); the lead-lifecycle job only reads it.
export default defineField({
  universalIdentifier: PERSON_B6C.firstMessageAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE_TIME,
  name: 'firstMessageAt',
  label: 'كلمنا إمتى',
  description: 'أول رسالة منه لينا. مثال: ١٥ ديسمبر ٣:٣٠ م',
  icon: 'IconMessageCircle',
  isNullable: true,
  defaultValue: null,
});
