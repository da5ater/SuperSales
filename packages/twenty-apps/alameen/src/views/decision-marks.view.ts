import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DECISION_MARK, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = DECISION_MARK.field;

// The skipped and snoozed decisions, newest answer first. Reached from Settings, not the menu.
export default defineView({
  universalIdentifier: uid('view.decisionMarks'),
  name: 'كل القرارات المؤجلة',
  objectUniversalIdentifier: DECISION_MARK.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconClockPause',
  position: 0,
  fields: columns('view.decisionMarks', [F.name, F.action, F.until, F.version, F.updatedAt]),
  sorts: [{ universalIdentifier: uid('view.decisionMarks.sort.updatedAt'), fieldMetadataUniversalIdentifier: F.updatedAt, direction: ViewSortDirection.DESC }],
});
