import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON_B60 } from 'src/ids';

// Whether the buyer can pay now or must sell their own place first (#60, Sales Script objection 4): a buyer
// who must sell first buys only once that sale closes, so the seller lead in لازم يبيع الأول is the one to push.
export default defineField({
  universalIdentifier: PERSON_B60.moneyReadiness,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'moneyReadiness',
  label: 'الفلوس',
  description: 'المشتري فلوسه جاهزة ولا لازم يبيع الأول. مثال: لازم يبيع الأول',
  icon: 'IconCoins',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON_B60.moneyReadiness, [
    ['READY', 'جاهزة', 'green'],
    ['MUST_SELL_FIRST', 'لازم يبيع الأول', 'orange'],
  ]),
});
