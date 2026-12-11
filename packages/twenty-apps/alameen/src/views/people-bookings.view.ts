import {
  defineView,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewFilterGroupLogicalOperator,
  ViewFilterOperand,
  ViewSortDirection,
  ViewType,
} from 'twenty-sdk/define';

import { PERSON, PERSON_B6C, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.bookings';
const UPCOMING = uid(`${KEY}.group.upcoming`);

// المواعيد on الناس: booked calls and shoots from today on, the nearest first.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'المواعيد',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconCalendarCheck',
  position: 13,
  fields: columns(KEY, [P.name.universalIdentifier, PERSON_B6C.bookedAt, PERSON.buyerStage, PERSON.sellerStage, P.phones.universalIdentifier]),
  filterGroups: [{ universalIdentifier: UPCOMING, logicalOperator: ViewFilterGroupLogicalOperator.OR }],
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.today`), fieldMetadataUniversalIdentifier: PERSON_B6C.bookedAt, operand: ViewFilterOperand.IS_TODAY, value: '', viewFilterGroupUniversalIdentifier: UPCOMING },
    { universalIdentifier: uid(`${KEY}.filter.future`), fieldMetadataUniversalIdentifier: PERSON_B6C.bookedAt, operand: ViewFilterOperand.IS_IN_FUTURE, value: '', viewFilterGroupUniversalIdentifier: UPCOMING },
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.bookedAt`), fieldMetadataUniversalIdentifier: PERSON_B6C.bookedAt, direction: ViewSortDirection.ASC }],
});
