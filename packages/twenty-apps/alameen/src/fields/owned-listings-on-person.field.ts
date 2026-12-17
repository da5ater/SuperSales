import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { LISTING, PERSON } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.ownedListings,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'ownedListings',
  label: 'عروضه',
  description: 'العروض اللي الشخص مالكها. مثال: عرض شقة شارع الجيش ١٢٠ م',
  icon: 'IconTag',
  relationTargetObjectMetadataUniversalIdentifier: LISTING.object,
  relationTargetFieldMetadataUniversalIdentifier: LISTING.field.owner,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
