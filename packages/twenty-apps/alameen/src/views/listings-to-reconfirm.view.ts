import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, sortBy } from 'src/views/on-current-record';

const F = LISTING.field;
const KEY = 'view.listings.toReconfirm';

// عروض محتاجة تأكيد (#81): the listings the freshness job moved to محتاج تأكيد, oldest confirmation first,
// with the owner to call.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'عروض محتاجة تأكيد',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.TABLE,
  icon: 'IconPhoneCheck',
  position: 4,
  fields: columns(KEY, [F.name, F.owner, F.lastConfirmedAt, F.askingPrice, F.dealType, F.property]),
  filters: [filterIs(KEY, F.status, ['UNCONFIRMED'])],
  sorts: [sortBy(KEY, F.lastConfirmedAt, ViewSortDirection.ASC)],
});
