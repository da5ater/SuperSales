import { defineView, ViewCalendarLayout, ViewType } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';
import { columns } from 'src/views/columns';

const F = VIEWING.field;
const KEY = 'view.viewings.calendar';

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'تقويم المعاينات',
  objectUniversalIdentifier: VIEWING.object,
  type: ViewType.CALENDAR,
  icon: 'IconCalendar',
  position: 1,
  calendarLayout: ViewCalendarLayout.MONTH,
  calendarFieldMetadataUniversalIdentifier: F.startsAt,
  fields: columns(KEY, [F.name, F.status, F.mode, F.buyer, F.realtor]),
});
