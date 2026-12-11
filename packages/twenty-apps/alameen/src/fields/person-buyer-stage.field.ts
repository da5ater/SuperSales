import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// [key, Arabic label, color], in board order. The event lines read the labels too.
export const BUYER_STAGES = [
  ['STARTED', 'اتواصل', 'gray'],
  ['QUALIFIED', 'مؤهل', 'sky'],
  ['CALL_BOOKED', 'مكالمة محجوزة', 'blue'],
  ['CALL', 'اتكلمنا', 'turquoise'],
  ['FEE_AGREED', 'وافق على العمولة', 'purple'],
  ['VIEWING', 'معاينة', 'orange'],
  ['DEAL', 'صفقة', 'green'],
  ['LOST', 'ضاع', 'red'],
] as const;

// Where a buyer stands. Empty means the person is not a buyer: being a buyer is having this stage, so there is
// no separate role to keep in step with it. A person who also sells has a sellerStage too and shows on both boards.
export default defineField({
  universalIdentifier: PERSON.buyerStage,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'buyerStage',
  label: 'مرحلة المشتري',
  icon: 'IconUserSearch',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.buyerStage, BUYER_STAGES),
});
