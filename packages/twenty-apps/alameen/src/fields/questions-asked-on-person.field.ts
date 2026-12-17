import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING_QUESTION, PERSON_B9 } from 'src/ids';

export default defineField({
  ...oneToMany(PERSON_B9.questionsAsked, 'questionsAsked', 'أسئلته', 'IconHelp', 'الأسئلة اللي الشخص سألها. مثال: الشقة فيها عداد غاز؟', { object: LISTING_QUESTION.object, field: LISTING_QUESTION.field.askedBy }),
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
});
