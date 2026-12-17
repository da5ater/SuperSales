import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { POST, POST_B99 } from 'src/ids';

// A post made by the post helper (#99) starts as a draft on اليوم; Mohamed's publish moves it to PUBLISHING
// and the post-publish function to PUBLISHED. A post entered by hand or pulled from the Page is published.
export const POST_STATUSES = [
  ['DRAFT', 'مسودة', 'gray'],
  ['PUBLISHING', 'بيتنشر', 'orange'],
  ['PUBLISHED', 'اتنشر', 'green'],
] as const;

export default defineField({
  universalIdentifier: POST_B99.status,
  objectUniversalIdentifier: POST.object,
  type: FieldType.SELECT,
  name: 'status',
  label: 'الحالة',
  description: 'البوست مسودة ولا اتنشر. مثال: مسودة',
  icon: 'IconProgressCheck',
  isNullable: false,
  defaultValue: "'PUBLISHED'",
  options: options(POST_B99.status, POST_STATUSES),
});
