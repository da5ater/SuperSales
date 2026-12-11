import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { CALL_VARIABLE, uid } from 'src/ids';
import { columns, withCount } from 'src/views/columns';
import { onCurrentRecord, shownOnly, sortBy } from 'src/views/on-current-record';

const F = CALL_VARIABLE.field;
const KEY = 'view.variable.calls';
export const CALLS_OF_VARIABLE_VIEW = uid(KEY);

// The calls a Variable was live on, counted in the footer (rows of trashed deals and calls left out), for the المكالمات tab of its page.
export default defineView({
  universalIdentifier: CALLS_OF_VARIABLE_VIEW,
  name: 'مكالمات المتغير',
  objectUniversalIdentifier: CALL_VARIABLE.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconPhoneCall',
  fields: withCount(columns(KEY, [F.name, F.call, F.createdAt]), [F.call]),
  filters: [onCurrentRecord(CALLS_OF_VARIABLE_VIEW, F.variable), shownOnly(CALLS_OF_VARIABLE_VIEW, F.shown)],
  sorts: [sortBy(KEY, F.createdAt, ViewSortDirection.DESC)],
});
