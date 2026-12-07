import {
  defineView,
  ViewFilterOperand,
  ViewSortDirection,
  ViewType,
} from 'twenty-sdk/define';

import { SIGHTING, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = SIGHTING.field;
export const PRICE_HISTORY_VIEW = uid('view.property.priceHistory');

// The sightings of the Property being shown, newest first: its price history. Used by the table
// widget on the Property record page, the way Twenty builds a relation table widget's view, except
// for visibility: Twenty shows an UNLISTED view only to the member who created it, and an app view
// has no creator. A TABLE_WIDGET view is not offered in the view picker either way.
export default defineView({
  universalIdentifier: PRICE_HISTORY_VIEW,
  name: 'سجل الأسعار',
  objectUniversalIdentifier: SIGHTING.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconChartLine',
  fields: columns(PRICE_HISTORY_VIEW, [F.name, F.seenAt, F.price, F.priceUnit, F.dealType, F.source, F.poster]),
  filters: [
    {
      universalIdentifier: uid(`${PRICE_HISTORY_VIEW}.filter.property`),
      fieldMetadataUniversalIdentifier: F.property,
      operand: ViewFilterOperand.IS,
      value: JSON.stringify({ selectedRecordIds: [], isCurrentRecordSelected: true }),
    },
  ],
  sorts: [
    {
      universalIdentifier: uid(`${PRICE_HISTORY_VIEW}.sort.seenAt`),
      fieldMetadataUniversalIdentifier: F.seenAt,
      direction: ViewSortDirection.DESC,
    },
  ],
});
