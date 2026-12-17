import { defineField, FieldType } from 'twenty-sdk/define';

import { nullable } from 'src/fields';
import { POST, POST_B99 } from 'src/ids';

// Why the last publish failed, as Facebook said it; cleared when the post goes live.
export default defineField({
  ...nullable(POST_B99.publishError, 'publishError', FieldType.TEXT, 'سبب فشل النشر', 'IconAlertCircle', 'محسوب: السبب زي ما فيسبوك قاله لو النشر فشل. مثال: الفيديو أطول من المسموح'),
  objectUniversalIdentifier: POST.object,
});
