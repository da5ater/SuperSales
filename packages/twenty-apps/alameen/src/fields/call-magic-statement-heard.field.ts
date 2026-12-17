import { defineField, FieldType } from 'twenty-sdk/define';

import { CALL, CALL_B59 } from 'src/ids';

// The lead said the call template's magic statement, in their own words (#59).
export default defineField({
  universalIdentifier: CALL_B59.magicStatementHeard,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.BOOLEAN,
  name: 'magicStatementHeard',
  label: 'قال الجملة السحرية',
  description: 'العميل قال الجملة السحرية بلسانه ولا لأ. مثال: متعلّم لو قالها',
  icon: 'IconSparkles',
  isNullable: false,
  defaultValue: false,
});
