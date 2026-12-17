import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { WISH, PERSON } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.wishes,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'wishes',
  label: 'طلباته',
  description: 'طلبات المشتري. مثال: طلب شقة ٣ أوض في الحي الشرقي',
  icon: 'IconHeartSearch',
  relationTargetObjectMetadataUniversalIdentifier: WISH.object,
  relationTargetFieldMetadataUniversalIdentifier: WISH.field.buyer,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
