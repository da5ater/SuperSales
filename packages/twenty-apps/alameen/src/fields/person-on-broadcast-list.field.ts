import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B63 } from 'src/ids';

// On our WhatsApp broadcast list (#63). A person ticks it by hand; nothing in the app sends to the list.
export default defineField({
  universalIdentifier: PERSON_B63.onBroadcastList,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.BOOLEAN,
  name: 'onBroadcastList',
  label: 'في البرودكاست',
  description: 'الشخص في قايمة البرودكاست على واتساب ولا لأ. مثال: متعلّم لو ضفناه',
  icon: 'IconSpeakerphone',
  isNullable: false,
  defaultValue: false,
});
