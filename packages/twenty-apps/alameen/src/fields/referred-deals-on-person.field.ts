import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { DEAL, DEAL_B67, PERSON_B67 } from 'src/ids';

export default defineField({
  ...oneToMany(PERSON_B67.referredDeals, 'referredDeals', 'صفقات جت عن طريقه', 'IconUserShare', 'الصفقات اللي جت عن طريق الشخص ده. مثال: صفقة شقة شارع الجيش ١٢٠ م', { object: DEAL.object, field: DEAL_B67.referrer }),
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
});
