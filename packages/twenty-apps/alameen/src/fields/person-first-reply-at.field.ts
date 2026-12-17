import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B6C } from 'src/ids';

// Our first reply to the lead (#61). A person may set it; the lead-lifecycle job fills it from the first logged
// Call only while it is empty, so a typed time always wins.
export default defineField({
  universalIdentifier: PERSON_B6C.firstReplyAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE_TIME,
  name: 'firstReplyAt',
  label: 'أول رد مننا',
  description: 'بيتملى من أول مكالمة لو فاضي. مثال: ١٥ ديسمبر ٣:٣٣ م',
  icon: 'IconMessageReply',
  isNullable: true,
  defaultValue: null,
});
