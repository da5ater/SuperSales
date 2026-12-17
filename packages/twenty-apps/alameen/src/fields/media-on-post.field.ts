import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { MEDIA, MEDIA_B99, POST, POST_B99 } from 'src/ids';

export default defineField({
  ...oneToMany(POST_B99.media, 'media', 'الملفات', 'IconPhoto', 'الملفات اللي البوست اتعمل منها. مثال: مطبخ ١', { object: MEDIA.object, field: MEDIA_B99.post }),
  objectUniversalIdentifier: POST.object,
});
