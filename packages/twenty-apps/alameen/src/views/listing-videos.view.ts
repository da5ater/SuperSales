import { defineView, ViewType } from 'twenty-sdk/define';

import { MEDIA, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, onCurrentRecord } from 'src/views/on-current-record';

const F = MEDIA.field;
export const LISTING_VIDEOS_VIEW = uid('view.listing.videos');

// The الفيديوهات table on the Listing page: its edited and published videos.
export default defineView({
  universalIdentifier: LISTING_VIDEOS_VIEW,
  name: 'فيديوهات العرض',
  objectUniversalIdentifier: MEDIA.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconMovie',
  fields: columns(LISTING_VIDEOS_VIEW, [F.name, F.file, F.stage, F.visibility, F.durationSeconds, F.descriptionAr]),
  filters: [
    onCurrentRecord(LISTING_VIDEOS_VIEW, F.listing),
    filterIs(LISTING_VIDEOS_VIEW, F.kind, ['VIDEO']),
    filterIs(LISTING_VIDEOS_VIEW, F.stage, ['EDITED', 'PUBLISHED']),
  ],
});
