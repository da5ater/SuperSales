import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { CALL, CALL_B59 } from 'src/ids';

// Which script the call ran (#59). On the call itself, not read from the person: one person can be both a seller
// and a buyer, and calls are grouped by it in Dashboards, which cannot reach through the person.
export default defineField({
  universalIdentifier: CALL_B59.branch,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.SELECT,
  name: 'branch',
  label: 'بايع ولا مشتري',
  description: 'المكالمة كانت مع بايع ولا مشتري (بتحدد السكريبت). مثال: مشتري',
  icon: 'IconArrowsLeftRight',
  isNullable: true,
  defaultValue: null,
  options: options(CALL_B59.branch, [
    ['SELLER', 'بايع', 'green'],
    ['BUYER', 'مشتري', 'blue'],
  ]),
});
