import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { AREA, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = AREA.field;

export default defineView({
  universalIdentifier: uid('view.areas'),
  name: 'كل المناطق',
  objectUniversalIdentifier: AREA.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconMap',
  position: 0,
  fields: columns('view.areas', [F.name, F.ring, F.medianPricePerM2, F.properties]),
});
