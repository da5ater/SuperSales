import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_SHARE, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = LISTING_SHARE.field;
export const SHARES_OF_OFFICE_VIEW = uid('view.office.listingShares');

// The listings the office being shown got from us and the split agreed, newest first, on its المكتب tab.
export default defineView({
  universalIdentifier: SHARES_OF_OFFICE_VIEW,
  name: 'عروض اتشاركت مع المكتب',
  objectUniversalIdentifier: LISTING_SHARE.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconShare2',
  fields: columns(SHARES_OF_OFFICE_VIEW, [F.name, F.listing, F.sharePercent, F.sharedAt, F.notes]),
  filters: [onCurrentRecord(SHARES_OF_OFFICE_VIEW, F.office)],
  sorts: [sortBy(SHARES_OF_OFFICE_VIEW, F.sharedAt, ViewSortDirection.DESC)],
});
