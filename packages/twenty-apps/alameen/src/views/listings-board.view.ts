import { defineView, ViewType } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const F = LISTING.field;
const KEY = 'view.listings.board';

// لوحة العروض (B16): one column per status, in the order a listing lives through them. Dragging a card to
// another column changes its status, the same edit the status field makes. Every listing has a status
// (not nullable), so the hidden empty column never holds a card.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'لوحة الحالة',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.KANBAN,
  icon: 'IconLayoutKanban',
  position: 3,
  mainGroupByFieldMetadataUniversalIdentifier: F.status,
  fields: columns(KEY, [F.name, F.askingPrice, F.dealType, F.lastConfirmedAt, F.askingGapPercent]),
  groups: kanbanGroups(KEY, ['AVAILABLE', 'UNCONFIRMED', 'RESERVED', 'SOLD', 'WITHDRAWN']),
});
