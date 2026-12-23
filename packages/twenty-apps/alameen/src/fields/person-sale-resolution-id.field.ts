import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B60 } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON_B60.saleResolutionId,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.UUID,
  name: 'saleResolutionId',
  label: 'مرجع فصل البيعة',
  description: 'بيتسجّل تلقائيًا عشان فصل البيعة مايتكررش. مثال: 7c1e9a2b-4d3f-4b6a-8e5c-1f2a3b4c5d6e',
  icon: 'IconFingerprint',
  isNullable: true,
  defaultValue: null,
});
