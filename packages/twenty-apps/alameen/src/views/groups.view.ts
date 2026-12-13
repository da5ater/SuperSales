import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { GROUP, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = GROUP.field;
const KEY = 'view.groups';

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'كل الجروبات',
  objectUniversalIdentifier: GROUP.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconUsersGroup',
  position: 0,
  fields: columns(KEY, [F.name, F.url, F.watched, F.replyMode, F.weeklyScore]),
});
