import { defineField, FieldType } from 'twenty-sdk/define';

import { nullable } from 'src/fields';
import { MEDIA, MEDIA_B99 } from 'src/ids';

// Written by the post-upload function: what Facebook would reject or re-encode, one line each. Empty is fine.
export default defineField({
  ...nullable(MEDIA_B99.specIssues, 'specIssues', FieldType.TEXT, 'مشاكل فيسبوك', 'IconAlertTriangle', 'محسوب وقت الرفع: اللي فيسبوك هيرفضه أو يضغطه. مثال: الفيديو أطول من ٩٠ ثانية'),
  objectUniversalIdentifier: MEDIA.object,
});
