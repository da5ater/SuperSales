import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, LISTING_B9, POST } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING_B9.posts, 'posts', 'المنشورات', 'IconSpeakerphone', 'البوستات اللي اتعملت للعرض. مثال: ريل عرض شقة شارع الجيش ١٢٠ م', { object: POST.object, field: POST.field.listing }),
  objectUniversalIdentifier: LISTING.object,
});
