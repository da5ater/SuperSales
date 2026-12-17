import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING_SHARE, OFFICE_B73 } from 'src/ids';

export default defineField({
  ...oneToMany(OFFICE_B73.listingShares, 'listingShares', 'عروض اتشاركت معاه', 'IconShare2', 'العروض اللي بعتناها للمكتب ده. مثال: عرض شقة شارع الجيش ١٢٠ م', {
    object: LISTING_SHARE.object,
    field: LISTING_SHARE.field.office,
  }),
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
});
