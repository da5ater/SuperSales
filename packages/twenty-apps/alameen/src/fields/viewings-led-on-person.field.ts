import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { B8_REVERSE, VIEWING } from 'src/ids';

export default defineField({
  universalIdentifier: B8_REVERSE.personViewingsLed,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'viewingsLed',
  label: 'معاينات وداها',
  icon: 'IconEye',
  relationTargetObjectMetadataUniversalIdentifier: VIEWING.object,
  relationTargetFieldMetadataUniversalIdentifier: VIEWING.field.realtor,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
