import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9 } from 'src/ids';

export default defineField({
  universalIdentifier: LISTING_B9.viviaCheckedAt,
  objectUniversalIdentifier: LISTING.object,
  type: FieldType.DATE_TIME,
  name: 'viviaCheckedAt',
  label: 'آخر مراجعة لفيفيا',
  description: 'وقت حساب التقدم والناقص مع بعض. مثال: النهارده الساعة ١٠ صباحًا',
  icon: 'IconClockCheck',
  isNullable: true,
  defaultValue: null,
});
