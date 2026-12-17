import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { CALL, CALL_B6C } from 'src/ids';

// What the lead objected to on this call (#58). The keys are the lost reasons' keys, so the two lists stay
// comparable. Twenty reads an empty pick as [], never null. Counted in Twenty's Dashboards, whose group-by
// splits a multi-select into its values.
export default defineField({
  universalIdentifier: CALL_B6C.objections,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.MULTI_SELECT,
  name: 'objections',
  label: 'اعتراضات سمعناها',
  description: 'اعتراضات العميل في المكالمة دي. مثال: رفض العمولة',
  icon: 'IconMessageExclamation',
  isNullable: true,
  defaultValue: null,
  options: options(CALL_B6C.objections, [
    ['NO_MIDDLEMAN', 'مش عايز وسيط', 'gray'],
    ['SELL_MYSELF', 'هيبيع بنفسه', 'orange'],
    ['REFUSED_FEE', 'رفض العمولة', 'red'],
    ['FAMILY_DECISION', 'لازم يرجع للعيلة', 'purple'],
    ['LOW_BUDGET', 'الميزانية قليلة', 'yellow'],
    ['OTHER', 'اعتراض تاني', 'pink'],
  ]),
});
