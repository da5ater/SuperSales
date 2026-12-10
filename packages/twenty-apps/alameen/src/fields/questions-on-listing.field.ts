import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, LISTING_B9, LISTING_QUESTION } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING_B9.questions, 'questions', 'الأسئلة', 'IconHelp', { object: LISTING_QUESTION.object, field: LISTING_QUESTION.field.listing }),
  objectUniversalIdentifier: LISTING.object,
});
