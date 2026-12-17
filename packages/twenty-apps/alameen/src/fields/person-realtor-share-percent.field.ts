import { defineField, FieldType, NumberDataType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B73 } from 'src/ids';

// A realtor's usual share (#71: Dad, the friend), of what stays with us after the partner office. The
// deal-money job copies it into a Deal they lead whose نصيب الوسيط % is empty; a deal's own percent wins.
export default defineField({
  universalIdentifier: PERSON_B73.realtorSharePercent,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.NUMBER,
  name: 'realtorSharePercent',
  label: 'نصيبه كوسيط %',
  description: 'بيتنقل لأي صفقة هو وسيطها ونصيب الوسيط فيها فاضي. مثال: ١٠',
  icon: 'IconUserStar',
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.FLOAT, decimals: 1 },
});
