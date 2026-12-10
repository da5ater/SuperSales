import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_QUESTION, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = LISTING_QUESTION.field;

export default defineView({
  universalIdentifier: uid('view.listingQuestions'),
  name: 'كل الأسئلة',
  objectUniversalIdentifier: LISTING_QUESTION.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconHelp',
  position: 0,
  fields: columns('view.listingQuestions', [F.question, F.answer, F.listing, F.askedAt, F.askedBy]),
  sorts: [{ universalIdentifier: uid('view.listingQuestions.sort.askedAt'), fieldMetadataUniversalIdentifier: F.askedAt, direction: ViewSortDirection.DESC }],
});
