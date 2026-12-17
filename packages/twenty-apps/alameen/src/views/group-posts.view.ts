import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { GROUP_POST, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortBy } from 'src/views/on-current-record';

const F = GROUP_POST.field;
const KEY = 'view.groupPosts';

// Every post from the groups, newest first.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'بوستات الجروبات',
  objectUniversalIdentifier: GROUP_POST.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconMessage',
  position: 0,
  fields: columns(KEY, [F.name, F.label, F.group, F.office, F.postedAt, F.replyStatus, F.template, F.sourceCode, F.wish]),
  sorts: [sortBy(KEY, F.postedAt, ViewSortDirection.DESC)],
});
