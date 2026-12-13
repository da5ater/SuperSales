import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';
import { columns } from 'src/views/columns';

const F = VIEWING.field;
const KEY = 'view.viewings';

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'المعاينات',
  objectUniversalIdentifier: VIEWING.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconEye',
  position: 0,
  fields: columns(KEY, [F.name, F.startsAt, F.status, F.mode, F.outcome, F.buyer, F.property, F.realtor, F.feePercent]),
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.startsAt`), fieldMetadataUniversalIdentifier: F.startsAt, direction: ViewSortDirection.DESC }],
});
