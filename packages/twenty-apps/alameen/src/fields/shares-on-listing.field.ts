import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, LISTING_B73, LISTING_SHARE } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING_B73.shares, 'shares', 'اتشارك مع', 'IconShare2', 'المكاتب اللي العرض اتشارك معاها. مثال: مشاركة مع مكتب النور', { object: LISTING_SHARE.object, field: LISTING_SHARE.field.listing }),
  objectUniversalIdentifier: LISTING.object,
});
