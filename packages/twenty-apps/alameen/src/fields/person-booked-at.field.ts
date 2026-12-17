import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B6C } from 'src/ids';

// The booked appointment (#56): the stage says which. A buyer at مكالمة محجوزة has a call, a seller at
// التصوير محجوز has a shoot. A future time pauses the lead's reminder chain; once past, the chain counts from it.
export default defineField({
  universalIdentifier: PERSON_B6C.bookedAt,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.DATE_TIME,
  name: 'bookedAt',
  label: 'المعاد المحجوز',
  description: 'المعاد المحجوز: مكالمة المشتري أو تصوير البايع. مثال: ١٦ ديسمبر ٤:٠٠ م',
  icon: 'IconCalendarCheck',
  isNullable: true,
  defaultValue: null,
});
