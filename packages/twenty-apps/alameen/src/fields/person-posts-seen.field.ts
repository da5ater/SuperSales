import { defineField, FieldType, NumberDataType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';

// Derived: written only by the broker jobs (src/jobs/broker.ts). Never typed by hand.
export default defineField({
  universalIdentifier: PERSON.postsSeen,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.NUMBER,
  name: 'postsSeen',
  label: 'بوستات شفناها',
  description: 'محسوب: متكتبش فيه. البوستات اللي نزلها في آخر سنة. مثال: ٧',
  icon: 'IconEye',
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
});
