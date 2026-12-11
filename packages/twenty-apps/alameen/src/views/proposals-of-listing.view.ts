import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PROPOSAL, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = PROPOSAL.field;
export const PROPOSALS_OF_LISTING_VIEW = uid('view.listing.proposals');

// The buyers the listing being shown was proposed to, newest first, on its الترشيحات tab.
export default defineView({
  universalIdentifier: PROPOSALS_OF_LISTING_VIEW,
  name: 'ترشيحات العرض',
  objectUniversalIdentifier: PROPOSAL.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconShare',
  fields: columns(PROPOSALS_OF_LISTING_VIEW, [F.name, F.buyer, F.proposedAt, F.outcome, F.note]),
  filters: [onCurrentRecord(PROPOSALS_OF_LISTING_VIEW, F.listing)],
  sorts: [sortBy(PROPOSALS_OF_LISTING_VIEW, F.proposedAt, ViewSortDirection.DESC)],
});
