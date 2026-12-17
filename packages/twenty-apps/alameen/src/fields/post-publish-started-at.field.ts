import { defineField, FieldType } from 'twenty-sdk/define';

import { nullable } from 'src/fields';
import { POST, POST_B99 } from 'src/ids';

// When a publish run claimed the post (#99): the first run to set it sends the post, any other run of the same
// publish (a replayed trigger, a second click) finds it set and sends nothing. Cleared when the post is a draft again.
export default defineField({
  ...nullable(POST_B99.publishStartedAt, 'publishStartedAt', FieldType.DATE_TIME, 'بدأ النشر', 'IconClockPlay', 'محسوب: وقت ما النشر بدأ. مثال: ١٥ ديسمبر ٥:٠٠ م'),
  objectUniversalIdentifier: POST.object,
});
