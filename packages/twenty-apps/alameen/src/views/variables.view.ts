import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { uid, VARIABLE } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortBy } from 'src/views/on-current-record';

const F = VARIABLE.field;
const KEY = 'view.variables';
export const VARIABLES_VIEW = uid(KEY);

// Every variable with its rules, the newest first; تحت التجربة lists the ones under test by their check day.
export default defineView({
  universalIdentifier: VARIABLES_VIEW,
  name: 'المتغيرات',
  objectUniversalIdentifier: VARIABLE.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconFlask',
  position: 0,
  fields: columns(KEY, [F.name, F.status, F.checkAfter, F.keepRule, F.dropRule, F.createdAt]),
  sorts: [sortBy(KEY, F.createdAt, ViewSortDirection.DESC)],
});
