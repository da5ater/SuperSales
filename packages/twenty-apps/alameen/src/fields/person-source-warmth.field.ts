import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// Whether the lead knew us before reaching out (#36). Its own field: not every جه منين value says which.
export default defineField({
  universalIdentifier: PERSON.sourceWarmth,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'sourceWarmth',
  label: 'يعرفنا؟',
  description: 'العميل كان يعرفنا قبل ما يكلمنا ولا أول مرة. مثال: يعرفنا',
  icon: 'IconTemperature',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.sourceWarmth, [
    ['WARM', 'يعرفنا', 'orange'],
    ['COLD', 'أول مرة', 'sky'],
  ]),
});
