import { defineField, FieldType } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';

export default defineField({
  universalIdentifier: uid('viewing.slotKey'),
  objectUniversalIdentifier: VIEWING.object,
  type: FieldType.UUID,
  name: 'slotKey',
  label: 'مرجع ميعاد الوسيط',
  description: 'مرجع تلقائي لمنع حجز نفس الميعاد مرتين من المكالمة. مثال: 7c1e9a2b-4d3f-4b6a-8e5c-1f2a3b4c5d6e',
  icon: 'IconFingerprint',
  isNullable: true,
  defaultValue: null,
});
