import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { POST, POST_B99, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = POST.field;
export const LISTING_POSTS_VIEW = uid('view.listing.posts');

export default defineView({
  universalIdentifier: LISTING_POSTS_VIEW,
  name: 'بوستات العرض',
  objectUniversalIdentifier: POST.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconSpeakerphone',
  fields: columns(LISTING_POSTS_VIEW, [F.name, POST_B99.status, F.channel, F.postType, F.url, F.postedAt, F.ctaKeyword]),
  filters: [onCurrentRecord(LISTING_POSTS_VIEW, F.listing)],
  sorts: [sortBy(LISTING_POSTS_VIEW, F.postedAt, ViewSortDirection.DESC)],
});
