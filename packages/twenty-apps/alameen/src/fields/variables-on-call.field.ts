import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { CALL, CALL_B12, CALL_VARIABLE } from 'src/ids';

export default defineField({
  ...oneToMany(CALL_B12.variables, 'variables', 'المتغيرات', 'IconFlask', 'المتغيرات اللي كانت شغالة في المكالمة. مثال: افتتاحية المكالمة الجديدة', { object: CALL_VARIABLE.object, field: CALL_VARIABLE.field.call }),
  objectUniversalIdentifier: CALL.object,
});
