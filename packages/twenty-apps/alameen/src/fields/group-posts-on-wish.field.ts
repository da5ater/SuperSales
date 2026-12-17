import { defineField, FieldType, RelationType } from 'twenty-sdk/define';

import { GROUP_POST, WISH, WISH_B15 } from 'src/ids';

// The group posts a Wish came from (B15): its own file, so wish.object.ts stays as it is.
export default defineField({
  universalIdentifier: WISH_B15.groupPosts,
  objectUniversalIdentifier: WISH.object,
  type: FieldType.RELATION,
  name: 'groupPosts',
  label: 'بوستات الجروبات',
  description: 'بوستات الجروبات اللي الطلب اتعمل منها. مثال: مطلوب شقة ٣ أوض في دسوق',
  icon: 'IconMessages',
  relationTargetObjectMetadataUniversalIdentifier: GROUP_POST.object,
  relationTargetFieldMetadataUniversalIdentifier: GROUP_POST.field.wish,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
