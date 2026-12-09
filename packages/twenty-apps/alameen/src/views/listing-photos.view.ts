import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MEDIA, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { filterIs, onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = MEDIA.field;
export const LISTING_PHOTOS_VIEW = uid('view.listing.photos');

// The الصور table on the Listing page: its photos by shot (a select sorts in option order), then order.
export default defineView({
  universalIdentifier: LISTING_PHOTOS_VIEW,
  name: 'صور العرض',
  objectUniversalIdentifier: MEDIA.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconPhoto',
  fields: columns(LISTING_PHOTOS_VIEW, [F.name, F.shot, F.file, F.visibility, F.sortOrder, F.descriptionAr]),
  filters: [onCurrentRecord(LISTING_PHOTOS_VIEW, F.listing), filterIs(LISTING_PHOTOS_VIEW, F.kind, ['PHOTO'])],
  sorts: [sortBy(LISTING_PHOTOS_VIEW, F.shot, ViewSortDirection.ASC), sortBy(LISTING_PHOTOS_VIEW, F.sortOrder, ViewSortDirection.ASC)],
});
