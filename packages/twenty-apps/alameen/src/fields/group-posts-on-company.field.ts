import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { GROUP_POST, OFFICE_B15 } from 'src/ids';

// The office's posts in the Facebook groups (B15 slice 5): a broker post makes the office, and its later posts link to it.
export default defineField({
  ...oneToMany(OFFICE_B15.groupPosts, 'groupPosts', 'بوستاته في الجروبات', 'IconMessages', 'البوستات اللي المكتب نزلها في جروبات الفيسبوك. مثال: عندنا شقق للبيع في كل دسوق', {
    object: GROUP_POST.object,
    field: GROUP_POST.field.office,
  }),
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
});
