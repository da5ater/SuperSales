import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { PERSON, SIGHTING } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.postedSightings,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'postedSightings',
  label: 'ظهورات نزلها',
  description: 'الظهورات اللي الشخص نزلها. مثال: ظهور شقة شارع الجيش ٢٬٣٠٠٬٠٠٠ جنيه',
  icon: 'IconEye',
  relationTargetObjectMetadataUniversalIdentifier: SIGHTING.object,
  relationTargetFieldMetadataUniversalIdentifier: SIGHTING.field.poster,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
