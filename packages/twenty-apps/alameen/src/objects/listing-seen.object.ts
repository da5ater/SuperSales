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
    nullable(F.name, 'name', FieldType.TEXT, 'مين شافه', 'IconUser', 'مين فتح العرض، بيتكتب لوحده. مثال: محمود'),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي اتفتح. مثال: عرض شقة شارع الجيش ١٢٠ م', { object: LISTING.object, field: LISTING_B9.seenBy }, OnDeleteAction.CASCADE),
    {
      universalIdentifier: F.userId,
      name: 'userId',
      type: FieldType.UUID,
      label: 'رقم المستخدم',
      description: 'رقم المستخدم اللي فتح العرض، بيتسجل لوحده. مثال: 3f2a9c1e-5b7d-4e8a-9c21-7d4e6a1b2c3d',
      icon: 'IconId',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.seenAt,
      name: 'seenAt',
      type: FieldType.DATE_TIME,
      label: 'اتشاف امتى',
      description: 'الوقت اللي العرض اتفتح فيه. مثال: ١٥ ديسمبر ٣:٣٠ م',
      icon: 'IconClock',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
