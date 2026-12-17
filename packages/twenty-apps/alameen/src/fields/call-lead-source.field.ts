import { defineField, FieldType } from 'twenty-sdk/define';

import { optionRows, options } from 'src/fields';
import leadSource from 'src/fields/person-lead-source.field';
import { CALL, CALL_B59 } from 'src/ids';

// Where this lead came from, as said on the call (#59). The person's جه منين list, under ids of its own, so calls
// can be grouped by source in Dashboards.
export default defineField({
  universalIdentifier: CALL_B59.leadSource,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.SELECT,
  name: 'leadSource',
  label: 'جه منين',
  description: 'العميل قال إنه جه منين في المكالمة. مثال: بوست',
  icon: 'IconSourceCode',
  isNullable: true,
  defaultValue: null,
  options: options(CALL_B59.leadSource, optionRows(leadSource.config.options)),
});
