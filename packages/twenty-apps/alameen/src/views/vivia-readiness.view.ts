import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, sortBy } from 'src/views/on-current-record';

const F = LISTING.field;
const KEY = 'view.listings.viviaReadiness';

// The available listings and what each still lacks before Vivia can answer from it, not ready first.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'جاهزية فيفيا',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.TABLE,
  icon: 'IconRobot',
  position: 3,
  fields: columns(KEY, [F.name, LISTING_B9.viviaReady, LISTING_B9.viviaProgress, LISTING_B9.viviaMissing, F.lastConfirmedAt, F.askingPrice]),
  filters: [filterIs(KEY, F.status, ['AVAILABLE'])],
  sorts: [sortBy(KEY, LISTING_B9.viviaReady, ViewSortDirection.ASC)],
});
