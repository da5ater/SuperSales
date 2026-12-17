import { defineField } from 'twenty-sdk/define';

import { manyToOne } from 'src/fields';
import { MEDIA, MEDIA_B99, POST_B99, POST } from 'src/ids';

// The post a file went into (#99): set when the post-upload function gathers it into a draft.
export default defineField({
  ...manyToOne(MEDIA_B99.post, 'post', 'البوست', 'IconSpeakerphone', 'البوست اللي الملف اتنشر فيه. مثال: ريل عرض شقة شارع الجيش ١٢٠ م', { object: POST.object, field: POST_B99.media }),
  objectUniversalIdentifier: MEDIA.object,
});
