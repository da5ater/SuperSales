import {
  defineView,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewFilterOperand,
  ViewSortDirection,
  ViewType,
} from 'twenty-sdk/define';

import { TASK, uid } from 'src/ids';
import { LEAD_TASK_KIND } from 'src/jobs/lead-lifecycle';
import { columns } from 'src/views/columns';

const T = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.fields;
const KEY = 'view.tasks.leadReminders';

// تذكيرات العملاء on المهام: the open reminders the lead-lifecycle job made about quiet leads, the oldest due first.
// The same tasks are decisions in القرارات on اليوم.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'تذكيرات العملاء',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconBellRinging',
  position: 1,
  fields: columns(KEY, [T.title.universalIdentifier, TASK.taskKind, T.status.universalIdentifier, T.dueAt.universalIdentifier, T.assignee.universalIdentifier]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.kind`),
      fieldMetadataUniversalIdentifier: TASK.taskKind,
      operand: ViewFilterOperand.IS,
      value: Object.values(LEAD_TASK_KIND),
    },
    {
      universalIdentifier: uid(`${KEY}.filter.open`),
      fieldMetadataUniversalIdentifier: T.status.universalIdentifier,
      operand: ViewFilterOperand.IS,
      value: ['TODO', 'IN_PROGRESS'],
    },
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.dueAt`), fieldMetadataUniversalIdentifier: T.dueAt.universalIdentifier, direction: ViewSortDirection.ASC }],
});
