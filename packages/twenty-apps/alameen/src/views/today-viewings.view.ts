import { defineView, ViewFilterGroupLogicalOperator, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, sortBy } from 'src/views/on-current-record';

const F = VIEWING.field;
const KEY = 'view.today.viewings';
export const TODAY_VIEWINGS_VIEW = uid(KEY);
const WHEN = uid(`${KEY}.group.when`);

// المعاينات الجاية on اليوم (B16 slice 6): the booked or confirmed viewings from this morning on, the soonest first,
// so a viewing earlier today that was never marked done still shows. تقويم المعاينات on المعاينات is the month
// view; Twenty has no calendar widget for a page.
export default defineView({
  universalIdentifier: TODAY_VIEWINGS_VIEW,
  name: 'المعاينات الجاية',
  objectUniversalIdentifier: VIEWING.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconCalendarEvent',
  fields: columns(KEY, [F.name, F.startsAt, F.buyer, F.status, F.property]),
  filterGroups: [{ universalIdentifier: WHEN, logicalOperator: ViewFilterGroupLogicalOperator.OR }],
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.today`), fieldMetadataUniversalIdentifier: F.startsAt, operand: ViewFilterOperand.IS_TODAY, value: '', viewFilterGroupUniversalIdentifier: WHEN },
    { universalIdentifier: uid(`${KEY}.filter.future`), fieldMetadataUniversalIdentifier: F.startsAt, operand: ViewFilterOperand.IS_IN_FUTURE, value: '', viewFilterGroupUniversalIdentifier: WHEN },
    filterIs(KEY, F.status, ['BOOKED', 'CONFIRMED']),
  ],
  sorts: [sortBy(KEY, F.startsAt, ViewSortDirection.ASC)],
});
