import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { MATCH, PERSON } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.matches,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'matches',
  label: 'مطابقاته',
  description: 'مطابقات المشتري مع العروض. مثال: مطابقة أحمد ← عرض شقة شارع الجيش ١٢٠ م',
  icon: 'IconArrowsJoin',
  relationTargetObjectMetadataUniversalIdentifier: MATCH.object,
  relationTargetFieldMetadataUniversalIdentifier: MATCH.field.buyer,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
