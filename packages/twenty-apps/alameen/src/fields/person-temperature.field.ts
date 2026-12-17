import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// How ready the lead is (#62). It also answers #36's seriousness: the same question asked twice.
export default defineField({
  universalIdentifier: PERSON.temperature,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'temperature',
  label: 'الجدية',
  description: 'العميل جاد قد إيه. مثال: سخن',
  icon: 'IconFlame',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.temperature, [
    ['HOT', 'سخن', 'red'],
    ['WARM', 'دافي', 'orange'],
    ['RESEARCHING', 'بيدوّر بس', 'gray'],
  ]),
});
