import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MATCH, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = MATCH.field;

export default defineView({
  universalIdentifier: uid('view.matches'),
  name: 'كل المطابقات',
  objectUniversalIdentifier: MATCH.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconArrowsJoin',
  position: 0,
  fields: columns('view.matches', [F.name, F.buyer, F.fit, F.status, F.listing, F.sighting, F.wish, F.createdAt]),
  sorts: [{ universalIdentifier: uid('view.matches.sort.createdAt'), fieldMetadataUniversalIdentifier: F.createdAt, direction: ViewSortDirection.DESC }],
});
