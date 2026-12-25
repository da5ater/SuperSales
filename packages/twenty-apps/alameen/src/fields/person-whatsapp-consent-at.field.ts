import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B63 } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON_B63.whatsappConsentAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE,
  name: 'whatsappConsentAt',
  label: 'وافق على واتساب',
  description: 'فاضي يعني مفيش موافقة. مثال: ١٠ ديسمبر',
  icon: 'IconBrandWhatsapp',
  isNullable: true,
  defaultValue: null,
});
