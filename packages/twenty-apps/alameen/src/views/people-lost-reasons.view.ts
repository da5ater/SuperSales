import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewType } from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.lostReasons';

// ضاعوا ليه on الناس (#58): one column per lost reason; each column's count is how many leads were lost for it.
export const LOST_REASONS = ['NO_MIDDLEMAN', 'SELL_MYSELF', 'REFUSED_FEE', 'FAMILY_DECISION', 'BOUGHT_ELSEWHERE', 'NOT_SERIOUS', 'WENT_SILENT', 'OTHER', 'LOW_BUDGET', 'SPAM'] as const;

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'ضاعوا ليه',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.KANBAN,
  icon: 'IconMoodSad',
  position: 15,
  mainGroupByFieldMetadataUniversalIdentifier: PERSON.lostReason,
  fields: columns(KEY, [P.name.universalIdentifier, PERSON.buyerStage, PERSON.sellerStage, PERSON.leadSource, P.phones.universalIdentifier]),
  groups: kanbanGroups(KEY, LOST_REASONS),
});
