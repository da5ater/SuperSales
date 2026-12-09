import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { uid, WISH_AREA } from 'src/ids';
import { columns } from 'src/views/columns';

const F = WISH_AREA.field;

export default defineView({
  universalIdentifier: uid('view.wishAreas'),
  name: 'كل مناطق الطلبات',
  objectUniversalIdentifier: WISH_AREA.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconMap',
  position: 0,
  fields: columns('view.wishAreas', [F.wish, F.area, F.createdAt]),
});
