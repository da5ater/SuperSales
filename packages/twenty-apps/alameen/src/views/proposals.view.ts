import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PROPOSAL, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortBy } from 'src/views/on-current-record';

const F = PROPOSAL.field;
const KEY = 'view.proposals';

// Every listing proposed to a buyer, newest first.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'كل الترشيحات',
  objectUniversalIdentifier: PROPOSAL.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconShare',
  position: 0,
  fields: columns(KEY, [F.name, F.buyer, F.listing, F.proposedAt, F.outcome, F.note, F.createdBy]),
  sorts: [sortBy(KEY, F.proposedAt, ViewSortDirection.DESC)],
});
