import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B63 } from 'src/ids';

// In our leads-only WhatsApp group (#63). A person ticks it by hand when they add or remove someone there.
export default defineField({
  universalIdentifier: PERSON_B63.inLeadsGroup,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.BOOLEAN,
  name: 'inLeadsGroup',
  label: 'في جروب العملاء',
  description: 'الشخص في جروب العملاء على واتساب ولا لأ. مثال: متعلّم لو ضفناه',
  icon: 'IconUsersGroup',
  isNullable: false,
  defaultValue: false,
});
