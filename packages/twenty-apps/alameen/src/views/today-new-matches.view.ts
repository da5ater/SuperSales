import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MATCH, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = MATCH.field;
const KEY = 'view.today.newMatches';
export const NEW_MATCHES_VIEW = uid(KEY);

// The مطابقات جديدة section of اليوم: matches nobody acted on yet, newest first. Changing a match's status
// takes it off.
export default defineView({
  universalIdentifier: NEW_MATCHES_VIEW,
  name: 'مطابقات جديدة',
  objectUniversalIdentifier: MATCH.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconArrowsJoin',
  fields: columns(KEY, [F.name, F.buyer, F.fit, F.listing, F.sighting, F.status, F.createdAt]),
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.status`), fieldMetadataUniversalIdentifier: F.status, operand: ViewFilterOperand.IS, value: ['NEW'] },
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.createdAt`), fieldMetadataUniversalIdentifier: F.createdAt, direction: ViewSortDirection.DESC }],
});
