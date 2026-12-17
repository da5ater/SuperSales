import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON_B63 } from 'src/ids';

// How the person agreed (#63), so a consent can be traced back if they ask why we message them.
export default defineField({
  universalIdentifier: PERSON_B63.whatsappConsentHow,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'whatsappConsentHow',
  label: 'وافق إزاي',
  description: 'وافق على رسايل واتساب إزاي. مثال: في مكالمة',
  icon: 'IconMessageCheck',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON_B63.whatsappConsentHow, [
    ['WHATSAPP', 'كتب على واتساب', 'green'],
    ['CALL', 'في مكالمة', 'blue'],
    ['IN_PERSON', 'وش لوش', 'purple'],
    ['OTHER', 'غير كده', 'gray'],
  ]),
});
