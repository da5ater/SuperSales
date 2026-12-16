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
import { BUYER_STAGES } from 'src/views/leads-buyers.view';
import { SELLER_STAGES } from 'src/views/leads-sellers.view';
import { LOST_REASONS } from 'src/views/people-lost-reasons.view';
import { filterIs, sortBy } from 'src/views/on-current-record';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.today.calls';
export const TODAY_CALLS_VIEW = uid(KEY);
const DUE = uid(`${KEY}.group.due`);

// '' is the empty option: Twenty's IS adds "or is null" for it, while IS_NOT LOST would drop every person with no
// stage (SQL NOT IN skips NULL).
const allBut = (values: readonly string[], left: string) => [...values.filter((value) => value !== left), ''];

// مكالمات النهارده on اليوم (B16, mockup artboard Main): who to call today, the same people القرارات holds as
// follow-ups and bookings (src/command-center/crm/decisions.ts and lead-decisions.ts), as a plain list beside
// it. A follow-up that is overdue or due today, or a booking for today, unless the lead is lost or spam.
export default defineView({
  universalIdentifier: TODAY_CALLS_VIEW,
  name: 'مكالمات النهارده',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconPhoneCall',
  fields: columns(KEY, [P.name.universalIdentifier, PERSON.followUpAt, PERSON_B6C.bookedAt, P.phones.universalIdentifier]),
  filterGroups: [{ universalIdentifier: DUE, logicalOperator: ViewFilterGroupLogicalOperator.OR }],
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.overdue`), fieldMetadataUniversalIdentifier: PERSON.followUpAt, operand: ViewFilterOperand.IS_IN_PAST, value: '', viewFilterGroupUniversalIdentifier: DUE },
    { universalIdentifier: uid(`${KEY}.filter.today`), fieldMetadataUniversalIdentifier: PERSON.followUpAt, operand: ViewFilterOperand.IS_TODAY, value: '', viewFilterGroupUniversalIdentifier: DUE },
    { universalIdentifier: uid(`${KEY}.filter.booked`), fieldMetadataUniversalIdentifier: PERSON_B6C.bookedAt, operand: ViewFilterOperand.IS_TODAY, value: '', viewFilterGroupUniversalIdentifier: DUE },
    filterIs(KEY, PERSON.buyerStage, allBut(BUYER_STAGES, 'LOST')),
    filterIs(KEY, PERSON.sellerStage, allBut(SELLER_STAGES, 'LOST')),
    filterIs(KEY, PERSON.lostReason, allBut(LOST_REASONS, 'SPAM')),
  ],
  sorts: [sortBy(KEY, PERSON.followUpAt, ViewSortDirection.ASC)],
});
