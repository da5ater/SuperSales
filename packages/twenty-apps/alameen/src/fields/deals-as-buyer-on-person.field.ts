import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { B8_REVERSE, DEAL } from 'src/ids';

export default defineField({
  universalIdentifier: B8_REVERSE.personDealsAsBuyer,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'dealsAsBuyer',
  label: 'صفقات اشترى فيها',
  description: 'الصفقات اللي الشخص اشترى فيها. مثال: صفقة شقة شارع الجيش ١٢٠ م',
  icon: 'IconHomeDollar',
  relationTargetObjectMetadataUniversalIdentifier: DEAL.object,
  relationTargetFieldMetadataUniversalIdentifier: DEAL.field.buyer,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
