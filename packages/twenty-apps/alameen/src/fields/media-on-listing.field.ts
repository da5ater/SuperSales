import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, LISTING_B9, MEDIA } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING_B9.media, 'media', 'الوسائط', 'IconPhoto', 'ملفات العرض (صور وفيديوهات). مثال: مطبخ ١', { object: MEDIA.object, field: MEDIA.field.listing }),
  objectUniversalIdentifier: LISTING.object,
});
