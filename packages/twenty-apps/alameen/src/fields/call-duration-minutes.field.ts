import { defineField, FieldType, NumberDataType } from 'twenty-sdk/define';

import { CALL, CALL_B59 } from 'src/ids';

export default defineField({
  universalIdentifier: CALL_B59.durationMinutes,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.NUMBER,
  name: 'durationMinutes',
  label: 'المدة (دقايق)',
  description: 'مدة المكالمة بالدقايق. مثال: ١٢',
  icon: 'IconClock',
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
});
