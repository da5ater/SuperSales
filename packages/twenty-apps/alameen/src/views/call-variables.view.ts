import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { CALL_VARIABLE, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = CALL_VARIABLE.field;
const KEY = 'view.callVariables';

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'كل متغيرات المكالمات',
  objectUniversalIdentifier: CALL_VARIABLE.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconFlask',
  position: 0,
  fields: columns(KEY, [F.name, F.variable, F.call, F.shown, F.createdAt]),
});
