import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_QUESTION, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = LISTING_QUESTION.field;
const KEY = 'view.listingQuestions.open';

// Questions with no approved answer yet: what Mohamed has to answer before Vivia can.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'أسئلة مستنية جواب',
  objectUniversalIdentifier: LISTING_QUESTION.object,
  type: ViewType.TABLE,
  icon: 'IconHelpCircle',
  position: 1,
  fields: columns(KEY, [F.question, F.listing, F.askedAt, F.askedBy, F.answer]),
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.answer`), fieldMetadataUniversalIdentifier: F.answer, operand: ViewFilterOperand.IS_EMPTY, value: '' },
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.askedAt`), fieldMetadataUniversalIdentifier: F.askedAt, direction: ViewSortDirection.ASC }],
});
