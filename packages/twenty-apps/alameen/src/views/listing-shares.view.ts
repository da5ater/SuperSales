import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_SHARE, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortBy } from 'src/views/on-current-record';

const F = LISTING_SHARE.field;
const KEY = 'view.listingShares';

// Every listing shared with another office and the split agreed, newest first.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'كل المشاركات',
  objectUniversalIdentifier: LISTING_SHARE.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconShare2',
  position: 0,
  fields: columns(KEY, [F.name, F.listing, F.office, F.sharePercent, F.sharedAt, F.notes, F.createdBy]),
  sorts: [sortBy(KEY, F.sharedAt, ViewSortDirection.DESC)],
});
