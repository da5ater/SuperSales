import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9 } from 'src/ids';

// Written only by the readiness job (src/jobs/readiness-run.ts), in the same update as viviaReady and
// viviaMissing: the share of the checklist that is done. Twenty stores a percentage as 0..1, so 0.75 shows 75%.
// Empty until the job has computed it.
export default defineField({
  universalIdentifier: LISTING_B9.viviaProgress,
  objectUniversalIdentifier: LISTING.object,
  type: FieldType.NUMBER,
  name: 'viviaProgress',
  label: 'تقدم فيفيا',
  description: 'محسوب: كام في المية من اللي فيفيا محتاجاه موجود. مثال: ٧٥٪',
  icon: 'IconProgressCheck',
  isNullable: true,
  defaultValue: null,
  universalSettings: { type: 'percentage', decimals: 0 },
});
