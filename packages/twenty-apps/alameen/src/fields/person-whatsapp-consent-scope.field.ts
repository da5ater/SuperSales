import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON_B63 } from 'src/ids';

export default defineField({
  universalIdentifier: PERSON_B63.whatsappConsentScope,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'whatsappConsentScope',
  label: 'نطاق موافقة واتساب',
  description: 'المشتري وافق على إيه بالتحديد، بصرف النظر عن عضوية الجروب. مثال: عروض مشابهة',
  icon: 'IconMessageCheck',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON_B63.whatsappConsentScope, [
    ['REQUEST_ONLY', 'العرض المطلوب بس', 'blue'],
    ['SIMILAR_LISTINGS', 'عروض مشابهة', 'green'],
    ['HOME_VALUE', 'تقييم العقار', 'purple'],
  ]),
});
