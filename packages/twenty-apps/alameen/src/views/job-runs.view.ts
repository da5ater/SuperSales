import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { JOB_RUN, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = JOB_RUN.field;

// Every job's latest run, the last started first. Reached from Settings, not the menu.
export default defineView({
  universalIdentifier: uid('view.jobRuns'),
  name: 'كل التشغيلات',
  objectUniversalIdentifier: JOB_RUN.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconPlayerPlay',
  position: 0,
  fields: columns('view.jobRuns', [F.name, F.status, F.step, F.progress, F.startedAt, F.heartbeatAt, F.finishedAt, F.error]),
  sorts: [{ universalIdentifier: uid('view.jobRuns.sort.startedAt'), fieldMetadataUniversalIdentifier: F.startedAt, direction: ViewSortDirection.DESC }],
});
