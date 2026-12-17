import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9 } from 'src/ids';

// Written only by the readiness job (src/jobs/readiness-run.ts), with viviaMissing in the same update: true
// exactly when nothing is missing. False until computed, so a listing nobody checked is never ready.
export default defineField({
  universalIdentifier: LISTING_B9.viviaReady,
  objectUniversalIdentifier: LISTING.object,
  type: FieldType.BOOLEAN,
  name: 'viviaReady',
  label: 'جاهز لفيفيا',
  description: 'محسوب: كل اللي فيفيا محتاجاه موجود. مثال: متعلّم لو العرض جاهز',
  icon: 'IconRobot',
  isNullable: false,
  defaultValue: false,
});
