import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON_B6C } from 'src/ids';

// Derived: written only by the lead-lifecycle job (src/jobs/lead-lifecycle.ts) from كلمنا إمتى and أول رد مننا.
// A hand edit is overwritten by the next run.
export default defineField({
  universalIdentifier: PERSON_B6C.replySpeed,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'replySpeed',
  label: 'سرعة أول رد',
  description: 'محسوب: متكتبش فيه. في ٥ دقايق لو أول رد جه بعد أول رسالة بخمس دقايق أو أقل. مثال: في ٥ دقايق',
  icon: 'IconClockBolt',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON_B6C.replySpeed, [
    ['IN_5', 'في ٥ دقايق', 'green'],
    ['LATE', 'متأخر', 'red'],
    ['NO_REPLY', 'مفيش رد', 'gray'],
  ]),
});
