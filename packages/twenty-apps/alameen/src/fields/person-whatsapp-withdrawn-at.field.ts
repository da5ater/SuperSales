import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B63 } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON_B63.whatsappWithdrawnAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE,
  name: 'whatsappWithdrawnAt',
  label: 'سحب موافقة واتساب',
  description: 'يوم سحب الموافقة. بنستبعده من العروض المشابهة حتى لو لسه في الجروب. مثال: ١١ ديسمبر',
  icon: 'IconMessageOff',
  isNullable: true,
  defaultValue: null,
});
