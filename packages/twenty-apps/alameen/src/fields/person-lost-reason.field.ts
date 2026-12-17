import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// Why a lead was lost (#58), for either stage list. SPAM stops every reminder and follow-up of the person,
// whatever the stages say (#109).
export default defineField({
  universalIdentifier: PERSON.lostReason,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'lostReason',
  label: 'ضاع ليه',
  description: 'العميل ضاع ليه. مثال: رفض العمولة',
  icon: 'IconMoodSad',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.lostReason, [
    ['NO_MIDDLEMAN', 'مش عايز وسيط', 'gray'],
    ['SELL_MYSELF', 'هيبيع بنفسه', 'orange'],
    ['REFUSED_FEE', 'رفض العمولة', 'red'],
    ['FAMILY_DECISION', 'قرار العيلة', 'purple'],
    ['BOUGHT_ELSEWHERE', 'اشترى من حتة تانية', 'blue'],
    ['NOT_SERIOUS', 'مش جاد', 'yellow'],
    ['WENT_SILENT', 'اختفى', 'sky'],
    ['OTHER', 'سبب تاني', 'pink'],
    ['LOW_BUDGET', 'الميزانية قليلة', 'orange'],
    ['SPAM', 'سبام', 'red'],
  ]),
});
