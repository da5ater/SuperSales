import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { LISTING_QUESTION, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = LISTING_QUESTION.field;
export const LISTING_QUESTIONS_VIEW = uid('view.listing.questions');

export default defineView({
  universalIdentifier: LISTING_QUESTIONS_VIEW,
  name: 'أسئلة العرض',
  objectUniversalIdentifier: LISTING_QUESTION.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconHelp',
  fields: columns(LISTING_QUESTIONS_VIEW, [F.question, F.answer, F.askedAt, F.askedBy]),
  filters: [onCurrentRecord(LISTING_QUESTIONS_VIEW, F.listing)],
  sorts: [sortBy(LISTING_QUESTIONS_VIEW, F.askedAt, ViewSortDirection.DESC)],
});
