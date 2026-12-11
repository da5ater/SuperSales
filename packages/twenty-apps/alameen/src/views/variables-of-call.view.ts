import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { CALL_VARIABLE, uid } from 'src/ids';
import { columns, withCount } from 'src/views/columns';
import { onCurrentRecord, shownOnly, sortBy } from 'src/views/on-current-record';

const F = CALL_VARIABLE.field;
const KEY = 'view.call.variables';
export const VARIABLES_OF_CALL_VIEW = uid(KEY);

// The variables live on the Call being shown, for its المتغيرات tab. Add New there makes a row of this call.
export default defineView({
  universalIdentifier: VARIABLES_OF_CALL_VIEW,
  name: 'متغيرات المكالمة',
  objectUniversalIdentifier: CALL_VARIABLE.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconFlask',
  fields: withCount(columns(KEY, [F.name, F.variable, F.createdAt]), [F.variable]),
  filters: [onCurrentRecord(VARIABLES_OF_CALL_VIEW, F.call), shownOnly(VARIABLES_OF_CALL_VIEW, F.shown)],
  sorts: [sortBy(KEY, F.createdAt, ViewSortDirection.DESC)],
});
