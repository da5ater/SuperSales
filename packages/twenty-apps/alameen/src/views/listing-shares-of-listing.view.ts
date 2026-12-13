import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_SHARE, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = LISTING_SHARE.field;
export const SHARES_OF_LISTING_VIEW = uid('view.listing.listingShares');

// The offices the listing being shown went to and the split agreed, newest first, on its المشاركات tab.
export default defineView({
  universalIdentifier: SHARES_OF_LISTING_VIEW,
  name: 'مشاركات العرض',
  objectUniversalIdentifier: LISTING_SHARE.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconShare2',
  fields: columns(SHARES_OF_LISTING_VIEW, [F.name, F.office, F.sharePercent, F.sharedAt, F.notes]),
  filters: [onCurrentRecord(SHARES_OF_LISTING_VIEW, F.listing)],
  sorts: [sortBy(SHARES_OF_LISTING_VIEW, F.sharedAt, ViewSortDirection.DESC)],
});
