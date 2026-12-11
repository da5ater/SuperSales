import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { OPS_EVENT, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = OPS_EVENT.field;

// The event list (الأحداث), newest first.
export default defineView({
  universalIdentifier: uid('view.opsEvents'),
  name: 'كل الأحداث',
  objectUniversalIdentifier: OPS_EVENT.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconBolt',
  position: 0,
  fields: columns('view.opsEvents', [F.name, F.eventType, F.occurredAt, F.person, F.listing, F.property, F.subjectObject]),
  sorts: [{ universalIdentifier: uid('view.opsEvents.sort.occurredAt'), fieldMetadataUniversalIdentifier: F.occurredAt, direction: ViewSortDirection.DESC }],
});
