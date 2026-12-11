import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { DEAL_VARIABLE, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = DEAL_VARIABLE.field;
const KEY = 'view.dealVariables';

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'كل متغيرات الصفقات',
  objectUniversalIdentifier: DEAL_VARIABLE.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconFlask',
  position: 0,
  fields: columns(KEY, [F.name, F.variable, F.deal, F.shown, F.createdAt]),
});
