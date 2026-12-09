import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OFFICE } from 'src/ids';

export default defineField({
  universalIdentifier: OFFICE.phones,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.PHONES,
  name: 'phones',
  label: 'التليفونات',
  icon: 'IconPhone',
  isNullable: true,
});
