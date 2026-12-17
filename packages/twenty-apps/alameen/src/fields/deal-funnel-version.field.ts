import { defineField, FieldType } from 'twenty-sdk/define';

import { DEAL, DEAL_B59 } from 'src/ids';

// The funnel version that brought this deal (#59), free text like the lead's and the call's.
export default defineField({
  universalIdentifier: DEAL_B59.funnelVersion,
  objectUniversalIdentifier: DEAL.object,
  type: FieldType.TEXT,
  name: 'funnelVersion',
  label: 'نسخة الفانل',
  description: 'نسخة الفانل اللي جابت الصفقة دي. مثال: فانل الريل ديسمبر',
  icon: 'IconFilter',
  isNullable: true,
  defaultValue: null,
});
