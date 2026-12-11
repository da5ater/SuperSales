import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DEAL_VARIABLE, uid } from 'src/ids';
import { columns, withCount } from 'src/views/columns';
import { onCurrentRecord, shownOnly, sortBy } from 'src/views/on-current-record';

const F = DEAL_VARIABLE.field;
const KEY = 'view.variable.deals';
export const DEALS_OF_VARIABLE_VIEW = uid(KEY);

// The deals a Variable was live on, counted in the footer (rows of trashed deals and calls left out), for the الصفقات tab of its page.
export default defineView({
  universalIdentifier: DEALS_OF_VARIABLE_VIEW,
  name: 'صفقات المتغير',
  objectUniversalIdentifier: DEAL_VARIABLE.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconHomeDollar',
  fields: withCount(columns(KEY, [F.name, F.deal, F.createdAt]), [F.deal]),
  filters: [onCurrentRecord(DEALS_OF_VARIABLE_VIEW, F.variable), shownOnly(DEALS_OF_VARIABLE_VIEW, F.shown)],
  sorts: [sortBy(KEY, F.createdAt, ViewSortDirection.DESC)],
});
