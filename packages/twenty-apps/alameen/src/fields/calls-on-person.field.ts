import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { CALL, PERSON } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON.calls,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'calls',
  label: 'مكالماته',
  description: 'المكالمات اللي اتعملت مع الشخص. مثال: مكالمة أحمد ١٤ ديسمبر',
  icon: 'IconPhoneCall',
  relationTargetObjectMetadataUniversalIdentifier: CALL.object,
  relationTargetFieldMetadataUniversalIdentifier: CALL.field.person,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
