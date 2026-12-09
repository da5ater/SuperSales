import {
  defineView,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewFilterGroupLogicalOperator,
  ViewFilterOperand,
  ViewSortDirection,
  ViewType,
} from 'twenty-sdk/define';

import { TASK, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const T = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.fields;
const KEY = 'view.today.callsDue';
export const CALLS_DUE_VIEW = uid(KEY);
const DUE_BY_TODAY = uid(`${KEY}.group.dueByToday`);

const filter = (name: string, fieldId: string, operand: ViewFilterOperand, value: string | string[], group?: string) => ({
  universalIdentifier: uid(`${KEY}.filter.${name}`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand,
  value,
  ...(group ? { viewFilterGroupUniversalIdentifier: group } : {}),
});

// The مكالمات مستحقة section of اليوم: open owner calls due today or overdue, oldest first. A TABLE_WIDGET
// view, so it stays out of the Tasks view picker.
export default defineView({
  universalIdentifier: CALLS_DUE_VIEW,
  name: 'مكالمات مستحقة',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.universalIdentifier,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconPhoneCall',
  fields: columns(KEY, [T.title.universalIdentifier, T.dueAt.universalIdentifier, T.assignee.universalIdentifier, TASK.taskKind, T.status.universalIdentifier]),
  filterGroups: [{ universalIdentifier: DUE_BY_TODAY, logicalOperator: ViewFilterGroupLogicalOperator.OR }],
  filters: [
    filter('taskKind', TASK.taskKind, ViewFilterOperand.IS, ['OWNER_CALL', 'OWNER_ESCALATION']),
    filter('status', T.status.universalIdentifier, ViewFilterOperand.IS, ['TODO', 'IN_PROGRESS']),
    filter('dueInPast', T.dueAt.universalIdentifier, ViewFilterOperand.IS_IN_PAST, '', DUE_BY_TODAY),
    filter('dueToday', T.dueAt.universalIdentifier, ViewFilterOperand.IS_TODAY, '', DUE_BY_TODAY),
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.dueAt`), fieldMetadataUniversalIdentifier: T.dueAt.universalIdentifier, direction: ViewSortDirection.ASC }],
});
