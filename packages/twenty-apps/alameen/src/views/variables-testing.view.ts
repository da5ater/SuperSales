import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { uid, VARIABLE } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, sortBy } from 'src/views/on-current-record';

const F = VARIABLE.field;
const KEY = 'view.variables.testing';

// The variables under test, the one to decide soonest first.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'تحت التجربة',
  objectUniversalIdentifier: VARIABLE.object,
  type: ViewType.TABLE,
  icon: 'IconFlask',
  position: 1,
  fields: columns(KEY, [F.name, F.checkAfter, F.keepRule, F.dropRule, F.status]),
  filters: [filterIs(KEY, F.status, ['TESTING'])],
  sorts: [sortBy(KEY, F.checkAfter, ViewSortDirection.ASC)],
});
