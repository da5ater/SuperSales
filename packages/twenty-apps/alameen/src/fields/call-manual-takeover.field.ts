import { defineField, FieldType } from 'twenty-sdk/define';

import { CALL, uid } from 'src/ids';

export default defineField({
  universalIdentifier: uid('call.manualTakeover'),
  objectUniversalIdentifier: CALL.object,
  type: FieldType.BOOLEAN,
  name: 'manualTakeover',
  label: 'استلم المكالمة بنفسه',
  description: 'المسؤول اختار يكمل بنفسه، مش تأكيد إن الرد الآلي وقف. مثال: متعلّم لو استلمها',
  icon: 'IconPhoneCall',
  isNullable: false,
  defaultValue: false,
});
