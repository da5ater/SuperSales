import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OPS_EVENT, PERSON } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.opsEvents,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'opsEvents',
  label: 'الأحداث',
  description: 'الأحداث اللي حصلت للشخص. مثال: اتنقل لمرحلة مؤهل',
  icon: 'IconBolt',
  relationTargetObjectMetadataUniversalIdentifier: OPS_EVENT.object,
  relationTargetFieldMetadataUniversalIdentifier: OPS_EVENT.field.person,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
