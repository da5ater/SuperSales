import { defineView, ViewType } from 'twenty-sdk/define';

import { LISTING, LISTING_B9, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const F = LISTING.field;
const KEY = 'view.listings.board';

// لوحة الحالة (B16, the Listings board): one column per status, in the order a listing lives through them. Dragging a card to
// another column changes its status, the same edit the status field makes. Every listing has a status
// (not nullable), so the hidden empty column never holds a card.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'لوحة الحالة',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.KANBAN,
  icon: 'IconLayoutKanban',
  position: 5,
  mainGroupByFieldMetadataUniversalIdentifier: F.status,
  fields: columns(KEY, [F.name, F.askingPrice, F.dealType, F.lastConfirmedAt, F.askingGapPercent, LISTING_B9.viviaProgress]).map((column) => ({
    ...column, isVisible: column.fieldMetadataUniversalIdentifier !== F.askingGapPercent,
  })),
  groups: kanbanGroups(KEY, ['AVAILABLE', 'UNCONFIRMED', 'RESERVED', 'SOLD', 'WITHDRAWN']),
});
