import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { STAGE_ITEMS } from 'src/fields/stage-requirements';
import { PERSON } from 'src/ids';

// What the person's current stage still needs filled in (src/fields/stage-requirements.ts). Written only by the
// stage-gaps job; empty means nothing is missing.
export default defineField({
  universalIdentifier: PERSON.stageMissing,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.MULTI_SELECT,
  name: 'stageMissing',
  label: 'ناقص للمرحلة',
  description: 'محسوب: اللي لسه ناقص عشان المرحلة. فاضي يعني مفيش ناقص. مثال: ناقص الميزانية',
  icon: 'IconListCheck',
  isNullable: true,
  options: options(
    PERSON.stageMissing,
    STAGE_ITEMS.map(([key, label]) => [key, label, 'orange'] as const),
  ),
});
