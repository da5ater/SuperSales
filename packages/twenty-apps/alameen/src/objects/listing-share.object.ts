import { defineObject, FieldType, NumberDataType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable } from 'src/fields';
import { LISTING, LISTING_B73, LISTING_SHARE, OFFICE_B73 } from 'src/ids';

const F = LISTING_SHARE.field;

// A listing shared with another office (#73), and the split agreed before it went out: the office's percent of
// our whole commission (buyer side plus seller side), the same number as a Deal's نصيب المكتب الشريك %. When a
// Deal on that listing names that office and leaves its percent empty, the deal-money job fills it from the
// newest of these rows, so the split agreed up front is the one the deal pays. Named by that job too.
export default defineObject({
  universalIdentifier: LISTING_SHARE.object,
  nameSingular: 'listingShare',
  namePlural: 'listingShares',
  labelSingular: 'مشاركة مع مكتب',
  labelPlural: 'المشاركات مع المكاتب',
  description: 'عرض بعتناه لمكتب تاني، امتى، واتفقنا على كام في المية قبلها',
  icon: 'IconShare2',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    // "office ← listing", written by the deal-money job when empty.
    nullable(F.name, 'name', FieldType.TEXT, 'المشاركة', 'IconAbc', 'اسم المشاركة بيتكتب لوحده (مكتب ← عرض). مثال: مكتب النور ← عرض شقة شارع الجيش ١٢٠ م'),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي بعتناه للمكتب التاني. مثال: عرض شقة شارع الجيش ١٢٠ م', { object: LISTING.object, field: LISTING_B73.shares }),
    manyToOne(F.office, 'office', 'المكتب', 'IconBuildingStore', 'المكتب اللي بعتناله العرض. مثال: مكتب النور', {
      object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
      field: OFFICE_B73.listingShares,
    }),
    {
      universalIdentifier: F.sharePercent,
      name: 'sharePercent',
      type: FieldType.NUMBER,
      label: 'نصيب المكتب %',
      // No default: a share someone has not filled in yet fills no deal.
      description: 'من عمولتنا كلها (المشتري والبايع). فاضية = لسه متفقناش. مثال: ٢٥',
      icon: 'IconPercentage',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 1 },
    },
    {
      universalIdentifier: F.sharedAt,
      name: 'sharedAt',
      type: FieldType.DATE_TIME,
      label: 'اتشارك يوم',
      description: 'اليوم اللي بعتنا فيه العرض للمكتب. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarShare',
      isNullable: false,
      defaultValue: 'now',
    },
    nullable(F.notes, 'notes', FieldType.TEXT, 'ملاحظات', 'IconNotes', 'أي حاجة تتفكر عن المشاركة دي. مثال: المكتب هيعرضه على عميل من طنطا'),
    ...arabicDefaultFields(F),
  ],
});
