import { defineField, FieldType } from 'twenty-sdk/define';

import { CALL, uid } from 'src/ids';

export default defineField({
  universalIdentifier: uid('call.callbackDueAt'),
  objectUniversalIdentifier: CALL.object,
  type: FieldType.DATE_TIME,
  name: 'callbackDueAt',
  label: 'نكلمه تاني إمتى',
  description: 'ميعاد الاتصال المتفق عليه وقت المكالمة. مثال: الخميس الساعة ٤ العصر',
  icon: 'IconPhoneCall',
  isNullable: true,
  defaultValue: null,
});
