import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OFFICE } from 'src/ids';

export default defineField({
  universalIdentifier: OFFICE.facebookPage,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.LINKS,
  name: 'facebookPage',
  label: 'صفحة الفيسبوك',
  description: 'رابط صفحة المكتب على فيسبوك. مثال: facebook.com/maktab.alnoor',
  icon: 'IconBrandFacebook',
  isNullable: true,
});
