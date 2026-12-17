import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { CALL, CALL_B59 } from 'src/ids';

// How committed the lead sounded, 1 to 10 (#59). A select, not a number: a number field cannot hold a value to
// 1-10, and Dashboards count calls per score.
export default defineField({
  universalIdentifier: CALL_B59.commitment,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.SELECT,
  name: 'commitment',
  label: 'الالتزام من ١٠',
  description: 'العميل كان ملتزم قد إيه، من ١ لـ ١٠. مثال: ٧',
  icon: 'IconGauge',
  isNullable: true,
  defaultValue: null,
  options: options(CALL_B59.commitment, [
    ['SCORE_1', '١', 'red'],
    ['SCORE_2', '٢', 'red'],
    ['SCORE_3', '٣', 'red'],
    ['SCORE_4', '٤', 'orange'],
    ['SCORE_5', '٥', 'orange'],
    ['SCORE_6', '٦', 'yellow'],
    ['SCORE_7', '٧', 'yellow'],
    ['SCORE_8', '٨', 'sky'],
    ['SCORE_9', '٩', 'green'],
    ['SCORE_10', '١٠', 'green'],
  ]),
});
