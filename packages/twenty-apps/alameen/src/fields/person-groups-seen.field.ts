import { defineField, FieldType, NumberDataType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';

// Derived: written only by the broker jobs (src/jobs/broker.ts). Never typed by hand.
export default defineField({
  universalIdentifier: PERSON.groupsSeen,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.NUMBER,
  name: 'groupsSeen',
  label: 'جروبات',
  description: 'محسوب: متكتبش فيه. جروبات الفيسبوك المختلفة اللي نزل فيها في آخر سنة. مثال: ٣',
  icon: 'IconUsersGroup',
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
});
