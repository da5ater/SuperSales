import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON_B68 } from 'src/ids';

// Why we keep in touch with this person (#68): they own a home, or we closed a deal with them. The nurture job
// sets and clears it every night (src/jobs/nurture.ts), so a hand edit lasts until the next run.
export default defineField({
  universalIdentifier: PERSON_B68.nurtureGroup,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'nurtureGroup',
  label: 'نتابعه ليه',
  description: 'بيحسبها الشغل الليلي: مالك عنده عقار، أو عميل خلصنا معاه صفقة. مثال: مالك',
  icon: 'IconHeartHandshake',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON_B68.nurtureGroup, [
    ['OWNER', 'مالك', 'blue'],
    ['PAST_CLIENT', 'عميل قديم', 'green'],
  ]),
});
