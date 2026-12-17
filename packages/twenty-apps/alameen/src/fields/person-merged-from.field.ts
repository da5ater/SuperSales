import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { PERSON_B64 } from 'src/ids';

const PERSON = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// Everyone merged into this person (they are in the trash).
export default defineField({
  ...oneToMany(PERSON_B64.mergedFrom, 'mergedFrom', 'اتدمج فيه', 'IconArrowMerge', 'الأشخاص اللي اتدمجوا في الشخص ده (في سلة المحذوفات). مثال: أحمد (مكرر)', { object: PERSON, field: PERSON_B64.mergedInto }),
  objectUniversalIdentifier: PERSON,
});
