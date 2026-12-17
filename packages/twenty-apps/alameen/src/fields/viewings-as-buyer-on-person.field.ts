import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { B8_REVERSE, VIEWING } from 'src/ids';

export default defineField({
  universalIdentifier: B8_REVERSE.personViewingsAsBuyer,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'viewingsAsBuyer',
  label: 'معايناته',
  description: 'المعاينات اللي الشخص عملها كمشتري. مثال: معاينة شقة شارع الجيش ١٥ ديسمبر',
  icon: 'IconEye',
  relationTargetObjectMetadataUniversalIdentifier: VIEWING.object,
  relationTargetFieldMetadataUniversalIdentifier: VIEWING.field.buyer,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
