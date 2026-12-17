import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { LISTING, PERSON } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.sourcedListings,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'sourcedListings',
  label: 'عروض جابها',
  description: 'العروض اللي الشخص جابها لنا. مثال: عرض شقة شارع الجيش ١٢٠ م',
  icon: 'IconTagStarred',
  relationTargetObjectMetadataUniversalIdentifier: LISTING.object,
  relationTargetFieldMetadataUniversalIdentifier: LISTING.field.sourcedBy,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
