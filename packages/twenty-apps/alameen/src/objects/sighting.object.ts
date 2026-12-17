import {
  defineObject,
  FieldType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, options } from 'src/fields';
import { MATCH, PERSON, PROPERTY, SIGHTING } from 'src/ids';

const F = SIGHTING.field;

// Where a sighting came from; the Deal's العقار جه منين offers the same list.
export const SIGHTING_SOURCES = [
  ['OWNER', 'المالك', 'green'],
  ['OTHER_OFFICE', 'مكتب تاني', 'orange'],
  ['FACEBOOK_GROUP', 'جروب فيسبوك', 'blue'],
  ['SIGN', 'يافطة', 'yellow'],
  ['OUR_DEAL', 'صفقة لينا', 'purple'],
  ['REFERRAL', 'ترشيح', 'turquoise'],
] as const;

// One time the market showed a Property: who posted it, where, when, at what price. Append-only:
// a new price is a new Sighting, so a Property's sightings are its price history. Edits are for typos.
export default defineObject({
  universalIdentifier: SIGHTING.object,
  nameSingular: 'sighting',
  namePlural: 'sightings',
  labelSingular: 'ظهور',
  labelPlural: 'الظهورات',
  description: 'مرة ظهر فيها العقار في السوق بسعر',
  icon: 'IconEye',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'وصف',
      description: 'وصف الظهور بإيجاز. مثال: شقة شارع الجيش ٢٬٣٠٠٬٠٠٠ جنيه',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.property,
      name: 'property',
      type: FieldType.RELATION,
      label: 'العقار',
      description: 'العقار اللي ظهر. مثال: شقة شارع الجيش ١٢٠ م',
      icon: 'IconBuildingCommunity',
      relationTargetObjectMetadataUniversalIdentifier: PROPERTY.object,
      relationTargetFieldMetadataUniversalIdentifier: PROPERTY.field.sightings,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'propertyId',
      },
    },
    {
      universalIdentifier: F.source,
      name: 'source',
      type: FieldType.SELECT,
      label: 'المصدر',
      description: 'الظهور جه منين. مثال: مكتب تاني',
      icon: 'IconSourceCode',
      isNullable: false,
      defaultValue: "'OWNER'",
      options: options(F.source, SIGHTING_SOURCES),
    },
    {
      universalIdentifier: F.postUrl,
      name: 'postUrl',
      type: FieldType.LINKS,
      label: 'رابط البوست',
      description: 'رابط البوست اللي شفناه. مثال: facebook.com/groups/dessouk.estate/posts/456',
      icon: 'IconLink',
      isNullable: true,
    },
    {
      // Ingestion idempotency key with postUrl (unique index sighting-ingest-key): a hash of the
      // post's text, set only by automated ingestion. Empty for hand-entered sightings, which
      // therefore never collide.
      universalIdentifier: F.contentHash,
      name: 'contentHash',
      type: FieldType.TEXT,
      label: 'بصمة البوست',
      description: 'بصمة نص البوست بتتحسب لوحدها عشان نكتشف المكرر. مثال: a1b2c3d4e5',
      icon: 'IconFingerprint',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.poster,
      name: 'poster',
      type: FieldType.RELATION,
      label: 'اللي نزله',
      description: 'الشخص اللي نزّل البوست. مثال: محمود',
      icon: 'IconUser',
      relationTargetObjectMetadataUniversalIdentifier:
        STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON.postedSightings,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'posterId',
      },
    },
    {
      // Event time: when the post appeared. recordedAt is when we logged it (#42).
      universalIdentifier: F.seenAt,
      name: 'seenAt',
      type: FieldType.DATE_TIME,
      label: 'اتشاف يوم',
      description: 'اليوم اللي شفنا فيه الظهور. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: F.recordedAt,
      name: 'recordedAt',
      type: FieldType.DATE_TIME,
      label: 'اتسجل يوم',
      description: 'اليوم اللي سجلناه فيه عندنا. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarPlus',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      ...egp,
      universalIdentifier: F.price,
      name: 'price',
      label: 'السعر',
      description: 'السعر المكتوب في الظهور. مثال: ٢٬٣٠٠٬٠٠٠ جنيه',
      icon: 'IconCash',
    },
    {
      universalIdentifier: F.priceUnit,
      name: 'priceUnit',
      type: FieldType.SELECT,
      label: 'السعر لكل',
      description: 'السعر ده لكل إيه. مثال: إجمالي',
      icon: 'IconRuler',
      isNullable: false,
      defaultValue: "'TOTAL'",
      options: options(F.priceUnit, [
        ['TOTAL', 'إجمالي', 'blue'],
        ['PER_M2', 'للمتر', 'green'],
        ['PER_QIRAT', 'للقيراط', 'orange'],
      ]),
    },
    {
      universalIdentifier: F.dealType,
      name: 'dealType',
      type: FieldType.SELECT,
      label: 'بيع ولا إيجار',
      description: 'إيجار: السعر في الشهر. تاريخ الأسعار ومتوسط المنطقة بيحسبوا البيع بس. مثال: بيع',
      icon: 'IconArrowsLeftRight',
      isNullable: false,
      defaultValue: "'SALE'",
      options: options(F.dealType, [
        ['SALE', 'بيع', 'blue'],
        ['RENT', 'إيجار', 'purple'],
      ]),
    },
    {
      universalIdentifier: F.notes,
      name: 'notes',
      type: FieldType.TEXT,
      label: 'ملاحظات',
      description: 'أي حاجة تتفكر عن الظهور. مثال: صاحب الإعلان سمسار',
      icon: 'IconNotes',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.matches,
      name: 'matches',
      type: FieldType.RELATION,
      label: 'مطابقات',
      description: 'مطابقات الطلبات مع الظهور ده. مثال: مطابقة أحمد ← ظهور شقة شارع الجيش',
      icon: 'IconArrowsJoin',
      relationTargetObjectMetadataUniversalIdentifier: MATCH.object,
      relationTargetFieldMetadataUniversalIdentifier: MATCH.field.sighting,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    ...arabicDefaultFields(F),
  ],
});
