import { defineObject, FieldType, OnDeleteAction } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable } from 'src/fields';
import { LISTING, LISTING_B9, LISTING_SEEN } from 'src/ids';

const F = LISTING_SEEN.field;

// A user opened a listing: it leaves that user's جديد strip on اليوم and shows in شافه on the listing. One row
// per (listing, user), by an id from the pair, so opening twice keeps one row. Written only by the new-listings
// routes (src/pulse); not in the menu. The user is the signed-in user's id (the token's userId,
// not the workspace member's), kept as a plain UUID, not a relation: a user is not a record the app can point at.
export default defineObject({
  universalIdentifier: LISTING_SEEN.object,
  nameSingular: 'listingSeen',
  namePlural: 'listingSeens',
  labelSingular: 'مشاهدة عرض',
  labelPlural: 'مشاهدات العروض',
  description: 'مين فتح العرض وامتى',
  icon: 'IconEye',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    // The user's name when they opened it.
    nullable(F.name, 'name', FieldType.TEXT, 'مين شافه', 'IconUser'),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', { object: LISTING.object, field: LISTING_B9.seenBy }, OnDeleteAction.CASCADE),
    {
      universalIdentifier: F.userId,
      name: 'userId',
      type: FieldType.UUID,
      label: 'رقم المستخدم',
      icon: 'IconId',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.seenAt,
      name: 'seenAt',
      type: FieldType.DATE_TIME,
      label: 'اتشاف امتى',
      icon: 'IconClock',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
