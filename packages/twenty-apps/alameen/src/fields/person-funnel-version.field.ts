import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B59 } from 'src/ids';

// The funnel version this lead came in through (#59). Free text like the call's نسخة الفانل: a select would need
// an app release for every new funnel.
export default defineField({
  universalIdentifier: PERSON_B59.funnelVersion,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.TEXT,
  name: 'funnelVersion',
  label: 'نسخة الفانل',
  description: 'نسخة الفانل اللي جابت العميل. مثال: فانل الريل ديسمبر',
  icon: 'IconFilter',
  isNullable: true,
  defaultValue: null,
});
