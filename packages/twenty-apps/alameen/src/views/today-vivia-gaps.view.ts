import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, sortBy } from 'src/views/on-current-record';

const F = LISTING.field;
const KEY = 'view.today.viviaGaps';
export const TODAY_VIVIA_GAPS_VIEW = uid(KEY);

// عروض ناقصها حاجة لفيفيا on اليوم (B16, mockup artboard Main): the available listings Vivia can't answer from yet
// and what each lacks, the longest unconfirmed first. جاهزية فيفيا on العروض is the full table.
export default defineView({
  universalIdentifier: TODAY_VIVIA_GAPS_VIEW,
  name: 'عروض ناقصها حاجة لفيفيا',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconRobot',
  fields: columns(KEY, [F.name, LISTING_B9.viviaProgress, LISTING_B9.viviaMissing]),
  filters: [
    filterIs(KEY, F.status, ['AVAILABLE']),
    { universalIdentifier: uid(`${KEY}.filter.notReady`), fieldMetadataUniversalIdentifier: LISTING_B9.viviaReady, operand: ViewFilterOperand.IS, value: 'false' },
  ],
  sorts: [sortBy(KEY, F.lastConfirmedAt, ViewSortDirection.ASC)],
});
