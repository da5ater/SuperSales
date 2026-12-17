import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// Whether the buyer lives here or abroad (#36): someone abroad buys from photos and calls at odd hours.
export default defineField({
  universalIdentifier: PERSON.residence,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'residence',
  label: 'ساكن فين',
  description: 'ساكن هنا ولا مسافر برا. مثال: مقيم هنا',
  icon: 'IconPlaneDeparture',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.residence, [
    ['LOCAL', 'مقيم هنا', 'blue'],
    ['ABROAD', 'مسافر برا', 'purple'],
  ]),
});
