import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { GROUP_POST, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortBy } from 'src/views/on-current-record';

const F = GROUP_POST.field;
const KEY = 'view.groupPosts.agentLog';

// What the group reply agent decided (shadow mode, nothing was sent), newest first. The IS filter lists the three
// decisions: Twenty draws IS_NOT_EMPTY as an English chip (see hot-buyers).
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'سجل ردود الوكيل',
  objectUniversalIdentifier: GROUP_POST.object,
  type: ViewType.TABLE,
  icon: 'IconRobot',
  position: 1,
  fields: columns(KEY, [F.name, F.agentAction, F.agentReply, F.agentAt, F.agentMark, F.template, F.group]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.${F.agentAction}`),
      fieldMetadataUniversalIdentifier: F.agentAction,
      operand: ViewFilterOperand.IS,
      value: ['WOULD_DM', 'WOULD_COMMENT', 'SKIPPED'],
    },
  ],
  sorts: [sortBy(KEY, F.agentAt, ViewSortDirection.DESC)],
});
