import {
  defineObject,
  FieldType,
  NumberDataType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, manyToOne, options } from 'src/fields';
import { B8_REVERSE, CALL, CALL_B69, LISTING, PROPERTY, VIEWING } from 'src/ids';

const F = VIEWING.field;
const PERSON_OBJECT = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;


// A buyer seeing a property (معاينة), in person or by video. One realtor per viewing, since booking (#106)
// keys a slot on one realtor and one time; anyone else who went is free text. Proof goes on the Files tab.
export default defineObject({
  universalIdentifier: VIEWING.object,
  nameSingular: 'viewing',
  namePlural: 'viewings',
  labelSingular: 'معاينة',
  labelPlural: 'المعاينات',
  description: 'مشتري بيشوف عقار: على الطبيعة أو فيديو',
  icon: 'IconEye',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'المعاينة',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.startsAt,
      name: 'startsAt',
      type: FieldType.DATE_TIME,
      label: 'الميعاد',
      icon: 'IconCalendarTime',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'BOOKED'",
      options: options(F.status, [
        ['BOOKED', 'محجوزة', 'blue'],
        ['CONFIRMED', 'متأكدة', 'purple'],
        ['DONE', 'اتعملت', 'green'],
        ['CANCELLED', 'اتلغت', 'gray'],
        ['NO_SHOW', 'ماجاش', 'red'],
      ]),
    },
    {
      universalIdentifier: F.mode,
      name: 'mode',
      type: FieldType.SELECT,
      label: 'النوع',
      icon: 'IconVideo',
      isNullable: false,
      defaultValue: "'IN_PERSON'",
      options: options(F.mode, [
        ['IN_PERSON', 'على الطبيعة', 'green'],
        ['VIDEO', 'فيديو', 'sky'],
      ]),
    },
    {
      universalIdentifier: F.outcome,
      name: 'outcome',
      type: FieldType.SELECT,
      label: 'النتيجة',
      icon: 'IconThumbUp',
      isNullable: true,
      defaultValue: null,
      options: options(F.outcome, [
        ['INTERESTED', 'مهتم', 'green'],
        ['THINKING', 'بيفكر', 'yellow'],
        ['OFFER', 'قدم عرض', 'purple'],
        ['NOT_INTERESTED', 'مش مهتم', 'gray'],
      ]),
    },
    manyToOne(F.buyer, 'buyer', 'المشتري', 'IconUser', { object: PERSON_OBJECT, field: B8_REVERSE.personViewingsAsBuyer }),
    manyToOne(F.property, 'property', 'العقار', 'IconBuildingCommunity', { object: PROPERTY.object, field: PROPERTY.field.viewings }),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', { object: LISTING.object, field: LISTING.field.viewings }),
    manyToOne(F.realtor, 'realtor', 'مين راح (الوسيط)', 'IconUserStar', { object: PERSON_OBJECT, field: B8_REVERSE.personViewingsLed }),
    {
      universalIdentifier: F.alsoWent,
      name: 'alsoWent',
      type: FieldType.TEXT,
      label: 'راح معاه',
      icon: 'IconUsers',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.feePercent,
      name: 'feePercent',
      type: FieldType.NUMBER,
      label: 'العمولة المتفق عليها %',
      icon: 'IconPercentage',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 2 },
    },
    {
      universalIdentifier: F.feeAgreedAt,
      name: 'feeAgreedAt',
      type: FieldType.DATE_TIME,
      label: 'اتفقنا على العمولة يوم',
      icon: 'IconCalendarCheck',
      isNullable: true,
      defaultValue: null,
    },
    // The call the fee was agreed on (#69): the fee is said on the phone before the buyer is shown anything.
    manyToOne(F.feeCall, 'feeCall', 'مكالمة الاتفاق على العمولة', 'IconPhoneCheck', { object: CALL.object, field: CALL_B69.feeViewings }),
    {
      ...egp,
      universalIdentifier: F.viewingFee,
      name: 'viewingFee',
      label: 'رسوم المعاينة اللي اتدفعت',
      icon: 'IconCash',
    },
    {
      universalIdentifier: F.notes,
      name: 'notes',
      type: FieldType.TEXT,
      label: 'ملاحظات',
      icon: 'IconNotes',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
