import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_SEEN, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = LISTING_SEEN.field;

// Who opened which listing, newest first. Reached from Settings, not the menu.
export default defineView({
  universalIdentifier: uid('view.listingSeens'),
  name: 'كل المشاهدات',
  objectUniversalIdentifier: LISTING_SEEN.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconEye',
  position: 0,
  fields: columns('view.listingSeens', [F.name, F.listing, F.seenAt]),
  sorts: [{ universalIdentifier: uid('view.listingSeens.sort.seenAt'), fieldMetadataUniversalIdentifier: F.seenAt, direction: ViewSortDirection.DESC }],
});
