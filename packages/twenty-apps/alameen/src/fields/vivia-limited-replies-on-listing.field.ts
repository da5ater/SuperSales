import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9 } from 'src/ids';

export default defineField({
  universalIdentifier: LISTING_B9.limitedReplies,
  objectUniversalIdentifier: LISTING.object,
  type: FieldType.TEXT,
  name: 'limitedReplies',
  label: 'إذن الردود المحدودة',
  description: 'رمز داخلي بيتغيّر مع كل اختيار من قائمة فيفيا. مثال: إلغاء الردود المحدودة للعرض ده.',
  icon: 'IconMessage',
  isNullable: true,
  defaultValue: null,
});
