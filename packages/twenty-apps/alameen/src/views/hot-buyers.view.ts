import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { BUYER_STAGES } from 'src/views/leads-buyers.view';
import { filterIs, sortBy } from 'src/views/on-current-record';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.hotBuyers';

// مشترين سخنين (#81): hot buyers still in play, next follow-up first. "Still in play" is every buyer stage
// but صفقة and ضاع, written out as an IS filter: Twenty draws IS_NOT_EMPTY as an English "NotEmpty" chip.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'مشترين سخنين',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconFlame',
  position: 11,
  fields: columns(KEY, [P.name.universalIdentifier, PERSON.buyerStage, PERSON.followUpAt, PERSON.leadSource, P.phones.universalIdentifier]),
  filters: [
    filterIs(KEY, PERSON.temperature, ['HOT']),
    filterIs(KEY, PERSON.buyerStage, BUYER_STAGES.filter((stage) => stage !== 'DEAL' && stage !== 'LOST')),
  ],
  sorts: [sortBy(KEY, PERSON.followUpAt, ViewSortDirection.ASC)],
});
