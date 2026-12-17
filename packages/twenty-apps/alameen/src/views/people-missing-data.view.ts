import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { sortsInOrder } from 'src/views/on-current-record';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.missingData';

// ناقصهم بيانات on الناس (B16 slice 5): people whose stage still needs something, by stage. Twenty draws the
// IS_NOT_EMPTY filter as an English "NotEmpty" chip, the same as on any other multi-select.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'ناقصهم بيانات',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconListCheck',
  position: 18,
  fields: columns(KEY, [P.name.universalIdentifier, PERSON.stageMissing, PERSON.buyerStage, PERSON.sellerStage, P.phones.universalIdentifier]),
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.stageMissing`), fieldMetadataUniversalIdentifier: PERSON.stageMissing, operand: ViewFilterOperand.IS_NOT_EMPTY, value: '' },
  ],
  sorts: sortsInOrder(uid(KEY), [
    [PERSON.buyerStage, ViewSortDirection.ASC],
    [PERSON.sellerStage, ViewSortDirection.ASC],
  ]),
});
