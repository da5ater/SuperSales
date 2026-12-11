import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { POST_STAT, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = POST_STAT.field;

export default defineView({
  universalIdentifier: uid('view.postStats'),
  name: 'كل الإحصائيات',
  objectUniversalIdentifier: POST_STAT.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconChartBar',
  position: 0,
  fields: columns('view.postStats', [F.post, F.capturedAt, F.source, F.reach, F.plays, F.watchTimeSeconds, F.comments, F.shares, F.dms]),
  sorts: [{ universalIdentifier: uid('view.postStats.sort.capturedAt'), fieldMetadataUniversalIdentifier: F.capturedAt, direction: ViewSortDirection.DESC }],
});
