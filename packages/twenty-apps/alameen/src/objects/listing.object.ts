import {
  DateDisplayFormat,
  defineObject,
  FieldType,
  NumberDataType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, options } from 'src/fields';
import { LISTING, MATCH, OPS_EVENT, PERSON, PROPERTY } from 'src/ids';

const F = LISTING.field;

// Our own offer on a Property. Not stored, with reason: "other offices list it too" is derived from
// the Property's sightings (source OTHER_OFFICE); "months on market" is listedAt shown relative (a
// stored count goes stale daily); past asking prices are in the record's timeline (app objects are
// audit-logged).
//
// Status moves: AVAILABLE ⇄ RESERVED → SOLD by hand. The freshness job alone moves
// AVAILABLE → UNCONFIRMED when lastConfirmedAt is 30 days old, then UNCONFIRMED → WITHDRAWN 14 days
// later; confirming sets lastConfirmedAt to now and the status back to AVAILABLE.
export default defineObject({
  universalIdentifier: LISTING.object,
  nameSingular: 'listing',
  namePlural: 'listings',
  labelSingular: 'عرض',
  labelPlural: 'العروض',
  description: 'عرضنا على عقار',
  icon: 'IconTag',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الاسم',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.property,
      name: 'property',
      type: FieldType.RELATION,
      label: 'العقار',
      icon: 'IconBuildingCommunity',
      relationTargetObjectMetadataUniversalIdentifier: PROPERTY.object,
      relationTargetFieldMetadataUniversalIdentifier: PROPERTY.field.listings,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'propertyId',
      },
    },
    {
      universalIdentifier: F.owner,
      name: 'owner',
      type: FieldType.RELATION,
      label: 'المالك',
      icon: 'IconUser',
      relationTargetObjectMetadataUniversalIdentifier:
        STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON.ownedListings,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'ownerId',
      },
    },
    {
      // Decides what the prices mean: a SALE price is the total, a RENT price is per month.
      universalIdentifier: F.dealType,
      name: 'dealType',
      type: FieldType.SELECT,
      label: 'البيع ولا الإيجار',
      description: 'بيع: الأسعار إجمالي. إيجار: الأسعار في الشهر',
      icon: 'IconArrowsLeftRight',
      isNullable: false,
      defaultValue: "'SALE'",
      options: options(F.dealType, [
        ['SALE', 'بيع', 'blue'],
        ['RENT', 'إيجار', 'purple'],
      ]),
    },
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'AVAILABLE'",
      options: options(F.status, [
        ['AVAILABLE', 'متاح', 'green'],
        ['RESERVED', 'محجوز', 'yellow'],
        ['SOLD', 'اتباع', 'blue'],
        ['WITHDRAWN', 'اتسحب', 'gray'],
        ['UNCONFIRMED', 'محتاج تأكيد', 'orange'],
      ]),
    },
    {
      universalIdentifier: F.lastConfirmedAt,
      name: 'lastConfirmedAt',
      type: FieldType.DATE_TIME,
      label: 'آخر تأكيد',
      icon: 'IconCalendarCheck',
      isNullable: false,
      defaultValue: 'now',
      universalSettings: { displayFormat: DateDisplayFormat.RELATIVE },
    },
    {
      universalIdentifier: F.listedAt,
      name: 'listedAt',
      type: FieldType.DATE_TIME,
      label: 'معروض من',
      icon: 'IconCalendarTime',
      isNullable: false,
      defaultValue: 'now',
      universalSettings: { displayFormat: DateDisplayFormat.RELATIVE },
    },
    {
      ...egp,
      universalIdentifier: F.askingPrice,
      name: 'askingPrice',
      label: 'السعر المطلوب',
      description: 'للبيع السعر كله، وللإيجار في الشهر',
      icon: 'IconCash',
    },
    {
      ...egp,
      universalIdentifier: F.bottomPrice,
      name: 'bottomPrice',
      label: 'أقل سعر',
      description: 'للبيع السعر كله، وللإيجار في الشهر',
      icon: 'IconCashOff',
    },
    {
      // What the seller wants in hand; we sell above it.
      ...egp,
      universalIdentifier: F.netPriceToSeller,
      name: 'netPriceToSeller',
      label: 'صافي للمالك',
      description: 'السعر اللي المالك عايزه في إيده، واحنا بنبيع فوقه',
      icon: 'IconWallet',
    },
    {
      // Derived: written only by the nightly area roll-up. Percent points, not Twenty's percentage type,
      // which shows a fraction times 100.
      universalIdentifier: F.askingGapPercent,
      name: 'askingGapPercent',
      type: FieldType.NUMBER,
      label: 'فرق عن السوق %',
      description: 'محسوب كل ليلة للبيع: السعر المطلوب فوق سعر السوق التقديري بكام في المية',
      icon: 'IconPercentage',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 1 },
    },
    {
      universalIdentifier: F.priceDropPlan,
      name: 'priceDropPlan',
      type: FieldType.TEXT,
      label: 'خطة تخفيض السعر',
      icon: 'IconTrendingDown',
      isNullable: true,
      defaultValue: null,
    },
    {
      // A value means installments are offered.
      universalIdentifier: F.downPaymentPercent,
      name: 'downPaymentPercent',
      type: FieldType.NUMBER,
      label: 'المقدم',
      icon: 'IconPercentage',
      isNullable: true,
      defaultValue: null,
      universalSettings: { type: 'percentage', decimals: 0 },
    },
    {
      universalIdentifier: F.installmentYears,
      name: 'installmentYears',
      type: FieldType.NUMBER,
      label: 'سنين التقسيط',
      icon: 'IconCalendarRepeat',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    {
      universalIdentifier: F.negotiable,
      name: 'negotiable',
      type: FieldType.BOOLEAN,
      label: 'قابل للتفاوض',
      icon: 'IconArrowsExchange',
      isNullable: false,
      defaultValue: false,
    },
    {
      universalIdentifier: F.bumpFrequency,
      name: 'bumpFrequency',
      type: FieldType.SELECT,
      label: 'المالك بيرفع البوست',
      icon: 'IconRepeat',
      isNullable: true,
      options: options(F.bumpFrequency, [
        ['DAILY', 'كل يوم', 'red'],
        ['WEEKLY', 'كل أسبوع', 'orange'],
        ['RARELY', 'نادراً', 'gray'],
      ]),
    },
    {
      // The seller's signed fee-on-sale paper; the scan goes in the record's files. Empty means not signed.
      universalIdentifier: F.feePaperSignedAt,
      name: 'feePaperSignedAt',
      type: FieldType.DATE_TIME,
      label: 'ورقة العمولة اتمضت يوم',
      description: 'فاضي يعني المالك لسه ممضاش. الورقة نفسها في الملفات',
      icon: 'IconSignature',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.matches,
      name: 'matches',
      type: FieldType.RELATION,
      label: 'مطابقات',
      icon: 'IconArrowsJoin',
      relationTargetObjectMetadataUniversalIdentifier: MATCH.object,
      relationTargetFieldMetadataUniversalIdentifier: MATCH.field.listing,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      universalIdentifier: F.opsEvents,
      name: 'opsEvents',
      type: FieldType.RELATION,
      label: 'الأحداث',
      icon: 'IconBolt',
      relationTargetObjectMetadataUniversalIdentifier: OPS_EVENT.object,
      relationTargetFieldMetadataUniversalIdentifier: OPS_EVENT.field.listing,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      // Who brought us this listing: one of our realtors, or anyone else (#89). Not the owner.
      universalIdentifier: F.sourcedBy,
      name: 'sourcedBy',
      type: FieldType.RELATION,
      label: 'جابه',
      icon: 'IconUserPlus',
      relationTargetObjectMetadataUniversalIdentifier:
        STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON.sourcedListings,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'sourcedById',
      },
    },
    ...arabicDefaultFields(F),
  ],
});
