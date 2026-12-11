import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewType } from 'twenty-sdk/define';

import { PERSON, PERSON_B6C, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.replySpeed';

// سرعة الرد on الناس (#61): one column per reply speed, so each column's count says how often the 5-minute promise
// holds. The speed is the job's: a card dragged to another column goes back on its next run.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'سرعة الرد',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.KANBAN,
  icon: 'IconClockBolt',
  position: 14,
  mainGroupByFieldMetadataUniversalIdentifier: PERSON_B6C.replySpeed,
  fields: columns(KEY, [P.name.universalIdentifier, PERSON_B6C.firstMessageAt, PERSON_B6C.firstReplyAt, PERSON.leadSource, P.phones.universalIdentifier]),
  groups: kanbanGroups(KEY, ['IN_5', 'LATE', 'NO_REPLY']),
});
