import { defineObject, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable, options } from 'src/fields';
import { LISTING, LISTING_B65, PERSON_B65, PROPOSAL } from 'src/ids';

const F = PROPOSAL.field;

// A listing proposed to a buyer (ترشيح): when, and what they answered. Logged by اتعرضت عليه on a new match
// (src/command-center/crm/decisions.ts), by the match jobs for a match someone moved past جديدة on its own
// page, or by hand for an offer made outside a match. The match jobs never match a buyer to a listing they
// were already proposed (src/jobs/match.ts). The answer is the person's: no job changes a Proposal once made.
export default defineObject({
  universalIdentifier: PROPOSAL.object,
  nameSingular: 'proposal',
  namePlural: 'proposals',
  labelSingular: 'ترشيح',
  labelPlural: 'الترشيحات',
  description: 'عرض اترشح لمشتري، امتى، وكان رده إيه',
  icon: 'IconShare',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    // "buyer ← listing". A Proposal made with New is named by the next match run (src/jobs/match-run.ts).
    nullable(F.name, 'name', FieldType.TEXT, 'الترشيح', 'IconAbc', 'اسم الترشيح (المشتري ← العرض). مثال: أحمد ← عرض شقة شارع الجيش ١٢٠ م'),
    manyToOne(F.buyer, 'buyer', 'المشتري', 'IconUser', 'المشتري اللي رشحناله العرض. مثال: أحمد', {
      object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      field: PERSON_B65.proposals,
    }),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي اترشح. مثال: عرض شقة شارع الجيش ١٢٠ م', { object: LISTING.object, field: LISTING_B65.proposals }),
    {
      universalIdentifier: F.proposedAt,
      name: 'proposedAt',
      type: FieldType.DATE_TIME,
      label: 'اترشح يوم',
      description: 'اليوم اللي رشحنا فيه العرض. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: F.outcome,
      name: 'outcome',
      type: FieldType.SELECT,
      label: 'رده',
      description: 'المشتري رد قال إيه. مثال: مهتم',
      icon: 'IconMessageReply',
      isNullable: false,
      defaultValue: "'WAITING'",
      options: options(F.outcome, [
        ['WAITING', 'لسه مردش', 'gray'],
        ['INTERESTED', 'مهتم', 'green'],
        ['NOT_INTERESTED', 'مش مهتم', 'red'],
      ]),
    },
    nullable(F.note, 'note', FieldType.TEXT, 'ملاحظة', 'IconNotes', 'أي حاجة تتفكر عن الترشيح. مثال: عايز يعاين يوم الجمعة'),
    ...arabicDefaultFields(F),
  ],
});
