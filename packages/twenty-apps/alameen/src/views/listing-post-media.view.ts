import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MEDIA, MEDIA_B99, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = MEDIA.field;
export const LISTING_POST_MEDIA_VIEW = uid('view.listing.postMedia');

// The ملفات البوست table on the Listing's البوست tab (#99): every edited or published photo and video, with
// what Facebook would reject or re-encode, so the brother sees a bad export right after his upload.
export default defineView({
  universalIdentifier: LISTING_POST_MEDIA_VIEW,
  name: 'ملفات بوستات العرض',
  objectUniversalIdentifier: MEDIA.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconPhotoVideo',
  fields: columns(LISTING_POST_MEDIA_VIEW, [F.name, F.file, F.kind, MEDIA_B99.specIssues, F.stage, MEDIA_B99.post, F.durationSeconds, F.widthPx, F.heightPx]),
  filters: [
    onCurrentRecord(LISTING_POST_MEDIA_VIEW, F.listing),
    filterIs(LISTING_POST_MEDIA_VIEW, F.kind, ['PHOTO', 'VIDEO']),
    filterIs(LISTING_POST_MEDIA_VIEW, F.stage, ['EDITED', 'PUBLISHED']),
  ],
  sorts: [sortBy(LISTING_POST_MEDIA_VIEW, F.createdAt, ViewSortDirection.DESC)],
});
