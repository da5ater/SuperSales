import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, LISTING_B9, LISTING_SEEN } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING_B9.seenBy, 'seenBy', 'مين شافه', 'IconEye', { object: LISTING_SEEN.object, field: LISTING_SEEN.field.listing }),
  objectUniversalIdentifier: LISTING.object,
});
