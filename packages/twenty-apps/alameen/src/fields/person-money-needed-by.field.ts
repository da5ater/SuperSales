import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';

// The date a seller needs the money by (#36): a near date makes a seller take a lower price.
export default defineField({
  universalIdentifier: PERSON.moneyNeededBy,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE,
  name: 'moneyNeededBy',
  label: 'محتاج الفلوس قبل',
  description: 'التاريخ اللي البايع محتاج الفلوس قبله. مثال: ١ مارس',
  icon: 'IconCalendarDollar',
  isNullable: true,
  defaultValue: null,
});
