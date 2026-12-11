import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PROPOSAL, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, sortBy } from 'src/views/on-current-record';

const F = PROPOSAL.field;
const KEY = 'view.proposals.waiting';

// Proposals with no answer yet, oldest first: the buyers to ask back.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'لسه مردوش',
  objectUniversalIdentifier: PROPOSAL.object,
  type: ViewType.TABLE,
  icon: 'IconHourglass',
  position: 1,
  fields: columns(KEY, [F.name, F.buyer, F.listing, F.proposedAt, F.note]),
  filters: [filterIs(KEY, F.outcome, ['WAITING'])],
  sorts: [sortBy(KEY, F.proposedAt, ViewSortDirection.ASC)],
});
