import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = LISTING.field;

export default defineView({
  universalIdentifier: uid('view.listings'),
  name: 'كل العروض',
  objectUniversalIdentifier: LISTING.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconTag',
  position: 0,
  fields: columns('view.listings', [
    F.name,
    F.property,
    F.status,
    F.dealType,
    F.askingPrice,
    F.askingGapPercent,
    F.lastConfirmedAt,
    F.trustedUntil,
    F.listedAt,
    F.owner,
    F.negotiable,
  ]).map((column) => ({
    ...column, isVisible: column.fieldMetadataUniversalIdentifier !== F.askingGapPercent,
  })),
  // Newest first, so a listing that just came in is at the top.
  sorts: [{ universalIdentifier: uid('view.listings.sort.createdAt'), fieldMetadataUniversalIdentifier: F.createdAt, direction: ViewSortDirection.DESC }],
});
