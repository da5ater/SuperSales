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
import { LISTING, PERSON, PROPERTY } from 'src/ids';

const F = LISTING.field;

// Our own offer on a Property. Not stored, with reason: "other offices list it too" is derived from
// the Property's sightings (source OTHER_OFFICE); "months on market" is listedAt shown relative (a
// stored count goes stale daily); past asking prices are in the record's timeline (app objects are
// audit-logged).
//
// Status moves: AVAILABLE ⇄ RESERVED → SOLD by hand. The freshness job (next PR) alone moves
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
    { ...egp, universalIdentifier: F.askingPrice, name: 'askingPrice', label: 'السعر المطلوب', icon: 'IconCash' },
    { ...egp, universalIdentifier: F.bottomPrice, name: 'bottomPrice', label: 'أقل سعر', icon: 'IconCashOff' },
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
    ...arabicDefaultFields(F),
  ],
});
