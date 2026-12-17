import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// How the lead reached us. Named leadSource, not source: Sighting.source is a different list.
export default defineField({
  universalIdentifier: PERSON.leadSource,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'leadSource',
  label: 'جه منين',
  description: 'العميل جه منين. مثال: بوست',
  icon: 'IconSourceCode',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.leadSource, [
    ['AD', 'إعلان', 'blue'],
    ['POST', 'بوست', 'sky'],
    ['GROUP', 'جروب', 'turquoise'],
    ['PAGE_DM', 'رسالة للصفحة', 'purple'],
    ['DIRECT_OUTREACH', 'احنا كلمناه', 'orange'],
    ['REFERRAL', 'ترشيح', 'green'],
    ['SIGN', 'يافطة', 'yellow'],
    ['DAD', 'بابا', 'pink'],
  ]),
});
