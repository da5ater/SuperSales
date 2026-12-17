import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { LISTING, LISTING_B9 } from 'src/ids';
import { READINESS_ITEMS } from 'src/vivia/readiness';

const COLOR = { CONFIRMED: 'orange', EDITED_VIDEO: 'purple' } as const;

// The readiness checklist: what the listing still lacks before Vivia can answer from it. Written only by the
// readiness job.
export default defineField({
  universalIdentifier: LISTING_B9.viviaMissing,
  objectUniversalIdentifier: LISTING.object,
  type: FieldType.MULTI_SELECT,
  name: 'viviaMissing',
  label: 'الناقص لفيفيا',
  description: 'محسوب: فاضي يعني جاهز. مثال: ناقص صورة المطبخ',
  icon: 'IconListCheck',
  isNullable: true,
  options: options(
    LISTING_B9.viviaMissing,
    READINESS_ITEMS.map(([key, label]) => [key, label, COLOR[key as keyof typeof COLOR] ?? 'red'] as const),
  ),
});
