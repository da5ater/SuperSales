import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { manyToOne } from 'src/fields';
import { PERSON_B64 } from 'src/ids';

const PERSON = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// Set by the person-merge jobs on a duplicate just before it goes to the trash: the person it was merged into
// (#64). Undo by hand: clear this, restore the duplicate from the trash and take the shared phone off the keeper.
export default defineField({
  ...manyToOne(PERSON_B64.mergedInto, 'mergedInto', 'اتدمج في', 'IconArrowMerge', 'الشخص اللي الشخص ده اتدمج فيه. مثال: أحمد', { object: PERSON, field: PERSON_B64.mergedFrom }),
  objectUniversalIdentifier: PERSON,
});
