import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { GROUP_POST, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = GROUP_POST.field;
export const GROUP_POSTS_OF_OFFICE_VIEW = uid('view.office.groupPosts');

// The office's posts in the Facebook groups, newest first, on its المكتب tab.
export default defineView({
  universalIdentifier: GROUP_POSTS_OF_OFFICE_VIEW,
  name: 'بوستات المكتب في الجروبات',
  objectUniversalIdentifier: GROUP_POST.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconMessages',
  fields: columns(GROUP_POSTS_OF_OFFICE_VIEW, [F.name, F.label, F.group, F.postedAt]),
  filters: [onCurrentRecord(GROUP_POSTS_OF_OFFICE_VIEW, F.office)],
  sorts: [sortBy(GROUP_POSTS_OF_OFFICE_VIEW, F.postedAt, ViewSortDirection.DESC)],
});
