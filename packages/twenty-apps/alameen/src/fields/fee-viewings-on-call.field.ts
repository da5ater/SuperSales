import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { CALL, CALL_B69, VIEWING } from 'src/ids';

export default defineField({
  ...oneToMany(CALL_B69.feeViewings, 'feeViewings', 'معاينات اتفقنا على عمولتها', 'IconEye', { object: VIEWING.object, field: VIEWING.field.feeCall }),
  objectUniversalIdentifier: CALL.object,
});
