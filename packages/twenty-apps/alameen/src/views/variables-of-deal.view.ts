import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DEAL_VARIABLE, uid } from 'src/ids';
import { columns, withCount } from 'src/views/columns';
import { onCurrentRecord, shownOnly, sortBy } from 'src/views/on-current-record';

const F = DEAL_VARIABLE.field;
const KEY = 'view.deal.variables';
export const VARIABLES_OF_DEAL_VIEW = uid(KEY);

// The variables live on the Deal being shown, for its المتغيرات tab. Add New there makes a row of this deal.
export default defineView({
  universalIdentifier: VARIABLES_OF_DEAL_VIEW,
  name: 'متغيرات الصفقة',
  objectUniversalIdentifier: DEAL_VARIABLE.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconFlask',
  fields: withCount(columns(KEY, [F.name, F.variable, F.createdAt]), [F.variable]),
  filters: [onCurrentRecord(VARIABLES_OF_DEAL_VIEW, F.deal), shownOnly(VARIABLES_OF_DEAL_VIEW, F.shown)],
  sorts: [sortBy(KEY, F.createdAt, ViewSortDirection.DESC)],
});
