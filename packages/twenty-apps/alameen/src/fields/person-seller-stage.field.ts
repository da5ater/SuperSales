import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// [key, Arabic label, color], in board order. The event lines read the labels too.
export const SELLER_STAGES = [
  ['STARTED', 'اتواصل', 'gray'],
  ['QUALIFIED', 'مؤهل', 'sky'],
  ['CALL', 'اتكلمنا', 'turquoise'],
  ['SHOOT_BOOKED', 'التصوير محجوز', 'purple'],
  ['LISTED', 'اتعرض', 'green'],
  ['LOST', 'ضاع', 'red'],
] as const;

// Where a seller stands. Empty means the person is not a seller.
export default defineField({
  universalIdentifier: PERSON.sellerStage,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'sellerStage',
  label: 'مرحلة البايع',
  icon: 'IconUserDollar',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.sellerStage, SELLER_STAGES),
});
