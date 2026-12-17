import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON_B60 } from 'src/ids';

// Whether the buyer will come to a viewing now or wants videos only (#60): a videos-only buyer gets the
// listing's videos, not a viewing slot.
export default defineField({
  universalIdentifier: PERSON_B60.viewingMode,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'viewingMode',
  label: 'المعاينة',
  description: 'المشتري هينزل يعاين دلوقتي ولا عايز فيديوهات بس. مثال: فيديوهات بس',
  icon: 'IconEye',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON_B60.viewingMode, [
    ['VISIT_NOW', 'ينزل يعاين دلوقتي', 'blue'],
    ['VIDEOS_ONLY', 'فيديوهات بس', 'purple'],
  ]),
});
