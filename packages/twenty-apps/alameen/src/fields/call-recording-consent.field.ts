import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { CALL, CALL_B59 } from 'src/ids';

// Whether the lead agreed to the call being recorded (#59). Empty means nobody asked.
export default defineField({
  universalIdentifier: CALL_B59.recordingConsent,
  objectUniversalIdentifier: CALL.object,
  type: FieldType.SELECT,
  name: 'recordingConsent',
  label: 'موافق على التسجيل',
  icon: 'IconMicrophone',
  isNullable: true,
  defaultValue: null,
  options: options(CALL_B59.recordingConsent, [
    ['YES', 'وافق', 'green'],
    ['NO', 'رفض', 'red'],
  ]),
});
