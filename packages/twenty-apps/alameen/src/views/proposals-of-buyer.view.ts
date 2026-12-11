import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PROPOSAL, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = PROPOSAL.field;
export const PROPOSALS_OF_BUYER_VIEW = uid('view.person.proposals');

// The listings proposed to the person being shown, newest first, on their العميل tab. Add New there logs
// one for this person.
export default defineView({
  universalIdentifier: PROPOSALS_OF_BUYER_VIEW,
  name: 'ترشيحات العميل',
  objectUniversalIdentifier: PROPOSAL.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconShare',
  fields: columns(PROPOSALS_OF_BUYER_VIEW, [F.name, F.listing, F.proposedAt, F.outcome, F.note]),
  filters: [onCurrentRecord(PROPOSALS_OF_BUYER_VIEW, F.buyer)],
  sorts: [sortBy(PROPOSALS_OF_BUYER_VIEW, F.proposedAt, ViewSortDirection.DESC)],
});
