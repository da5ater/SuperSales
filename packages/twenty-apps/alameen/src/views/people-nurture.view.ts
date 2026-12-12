import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PERSON_B68, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortBy } from 'src/views/on-current-record';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.nurture';

// تواصل شهري on الناس (#68): owners and past clients with no contact in NURTURE_DAYS, longest-waiting first, for
// the monthly home-value message. The nurture job sets each one's due date; "in the past" moves with the clock.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'تواصل شهري',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconHomeHeart',
  position: 16,
  fields: columns(KEY, [P.name.universalIdentifier, PERSON_B68.nurtureGroup, PERSON_B68.lastContactAt, PERSON_B68.nurtureDueAt, P.phones.universalIdentifier]),
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.due`), fieldMetadataUniversalIdentifier: PERSON_B68.nurtureDueAt, operand: ViewFilterOperand.IS_IN_PAST, value: '' },
  ],
  sorts: [sortBy(KEY, PERSON_B68.nurtureDueAt, ViewSortDirection.ASC)],
});
