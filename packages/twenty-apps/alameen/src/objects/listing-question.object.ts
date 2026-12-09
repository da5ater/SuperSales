import {
  defineObject,
  FieldType,
  OnDeleteAction,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable } from 'src/fields';
import { LISTING, LISTING_B9, LISTING_QUESTION, PERSON_B9 } from 'src/ids';

const F = LISTING_QUESTION.field;

// A question a buyer asked about a listing, and our approved answer. No status: a question is open while
// its answer is empty, and when it was answered is in the record's timeline.
export default defineObject({
  universalIdentifier: LISTING_QUESTION.object,
  nameSingular: 'listingQuestion',
  namePlural: 'listingQuestions',
  labelSingular: 'سؤال',
  labelPlural: 'الأسئلة',
  description: 'سؤال عن عرض وجوابه',
  icon: 'IconHelp',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.question,
  fields: [
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', { object: LISTING.object, field: LISTING_B9.questions }, OnDeleteAction.CASCADE),
    nullable(F.question, 'question', FieldType.TEXT, 'السؤال', 'IconHelp'),
    nullable(F.answer, 'answer', FieldType.TEXT, 'الجواب', 'IconMessageCheck', 'فيفيا هتقوله زي ما هو. فاضي يعني السؤال لسه مفتوح'),
    {
      universalIdentifier: F.askedAt,
      name: 'askedAt',
      type: FieldType.DATE_TIME,
      label: 'اتسأل يوم',
      icon: 'IconCalendarQuestion',
      isNullable: false,
      defaultValue: 'now',
    },
    manyToOne(F.askedBy, 'askedBy', 'سأله', 'IconUser', {
      object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      field: PERSON_B9.questionsAsked,
    }),
    // Twenty's default label field, kept but unused: the question is the label.
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc'),
    ...arabicDefaultFields(F),
  ],
});
