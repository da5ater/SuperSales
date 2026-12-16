import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MEDIA, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortsInOrder } from 'src/views/on-current-record';

const F = MEDIA.field;
export const PROPERTY_MEDIA_VIEW = uid('view.property.media');

// The الصور tab on the Property page: the property's photos and videos, photos first, by shot then order.
export default defineView({
  universalIdentifier: PROPERTY_MEDIA_VIEW,
  name: 'صور العقار',
  objectUniversalIdentifier: MEDIA.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconPhoto',
  fields: columns(PROPERTY_MEDIA_VIEW, [F.name, F.kind, F.shot, F.file, F.visibility, F.sortOrder]),
  filters: [onCurrentRecord(PROPERTY_MEDIA_VIEW, F.property)],
  sorts: sortsInOrder(PROPERTY_MEDIA_VIEW, [
    [F.kind, ViewSortDirection.ASC],
    [F.shot, ViewSortDirection.ASC],
    [F.sortOrder, ViewSortDirection.ASC],
  ]),
});
