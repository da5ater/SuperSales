import {
  defineObject,
  FieldType,
  NumberDataType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, manyToOne, optionRows, options, type ObjectField } from 'src/fields';
import leadSource from 'src/fields/person-lead-source.field';
import { B8_REVERSE, DEAL, DEAL_PAYMENT, LISTING, PROPERTY } from 'src/ids';
import { COLLECTIONS } from 'src/jobs/deal-money';
import { SIGHTING_SOURCES } from 'src/objects/sighting.object';

const F = DEAL.field;
const STANDARD = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS;

const percent = (universalIdentifier: string, name: string, label: string, decimals: number, isNullable: boolean): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER,
  label,
  icon: 'IconPercentage',
  isNullable,
  defaultValue: isNullable ? null : 1,
  universalSettings: { dataType: NumberDataType.FLOAT, decimals },
});
const money = (universalIdentifier: string, name: string, label: string, icon = 'IconCash', description?: string): ObjectField => ({
  ...egp,
  universalIdentifier,
  name,
  label,
  icon,
  ...(description ? { description } : {}),
});
// Written only by the deal-money job: a person's edit here is put back on its next run.
const DERIVED = 'محسوب كل ٥ دقايق من الدفعات، متعدلوش';
const collection = (universalIdentifier: string, name: string, label: string): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.SELECT,
  label,
  description: DERIVED,
  icon: 'IconReceipt',
  isNullable: false,
  defaultValue: "'UNPRICED'",
  options: options(universalIdentifier, COLLECTIONS),
});

// A sale or rent we brokered. The two sides are paired fields (a rent maps tenant to buyer, landlord to
// seller): a side's commission is its agreed amount when set, else its percent of the sold price, and 0%
// means we take nothing from that side. Everything under "محسوب" is written only by the deal-money job
// (src/jobs/deal-money.ts) from the deal's DealPayment rows, so the money is always EGP.
export default defineObject({
  universalIdentifier: DEAL.object,
  nameSingular: 'deal',
  namePlural: 'deals',
  labelSingular: 'صفقة',
  labelPlural: 'الصفقات',
  description: 'بيع أو إيجار خلصناه: العمولة من كل طرف واللي اتحصل منها',
  icon: 'IconHomeDollar',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الصفقة',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.stage,
      name: 'stage',
      type: FieldType.SELECT,
      label: 'المرحلة',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'AGREED'",
      options: options(F.stage, [
        ['AGREED', 'اتفقنا', 'blue'],
        ['CONTRACT_SIGNED', 'اتكتب العقد', 'purple'],
        ['CLOSED', 'خلصت', 'green'],
        ['FELL_THROUGH', 'اتفركشت', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.dealType,
      name: 'dealType',
      type: FieldType.SELECT,
      label: 'بيع ولا إيجار',
      description: 'إيجار: السعر في الشهر، والمستأجر مكان المشتري والمالك مكان البايع',
      icon: 'IconArrowsLeftRight',
      isNullable: false,
      defaultValue: "'SALE'",
      options: options(F.dealType, [
        ['SALE', 'بيع', 'blue'],
        ['RENT', 'إيجار', 'purple'],
      ]),
    },
    manyToOne(F.property, 'property', 'العقار', 'IconBuildingCommunity', { object: PROPERTY.object, field: PROPERTY.field.deals }),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', { object: LISTING.object, field: LISTING.field.deals }),
    manyToOne(F.buyer, 'buyer', 'المشتري', 'IconUser', { object: STANDARD.person.universalIdentifier, field: B8_REVERSE.personDealsAsBuyer }),
    manyToOne(F.seller, 'seller', 'البايع', 'IconUserDollar', { object: STANDARD.person.universalIdentifier, field: B8_REVERSE.personDealsAsSeller }),
    manyToOne(F.realtor, 'realtor', 'الوسيط بتاعنا', 'IconUserStar', { object: STANDARD.person.universalIdentifier, field: B8_REVERSE.personDealsLed }),
    manyToOne(F.partnerOffice, 'partnerOffice', 'المكتب الشريك', 'IconBuildingStore', { object: STANDARD.company.universalIdentifier, field: B8_REVERSE.companyPartnerDeals }),
    money(F.askingPrice, 'askingPrice', 'السعر المطلوب'),
    money(F.soldPrice, 'soldPrice', 'اتباع بكام', 'IconCash', 'للإيجار: في الشهر'),
    {
      universalIdentifier: F.agreedAt,
      name: 'agreedAt',
      type: FieldType.DATE_TIME,
      label: 'اتفقنا يوم',
      icon: 'IconCalendarCheck',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: F.buyerFoundVia,
      name: 'buyerFoundVia',
      type: FieldType.SELECT,
      label: 'المشتري جه منين',
      icon: 'IconSourceCode',
      isNullable: true,
      defaultValue: null,
      options: options(F.buyerFoundVia, optionRows(leadSource.config.options)),
    },
    {
      universalIdentifier: F.propertyFoundVia,
      name: 'propertyFoundVia',
      type: FieldType.SELECT,
      label: 'العقار جه منين',
      icon: 'IconSourceCode',
      isNullable: true,
      defaultValue: null,
      options: options(F.propertyFoundVia, SIGHTING_SOURCES),
    },
    percent(F.buyerPercent, 'buyerPercent', 'عمولة المشتري %', 2, false),
    money(F.buyerAgreedAmount, 'buyerAgreedAmount', 'عمولة المشتري مبلغ متفق عليه', 'IconCash', 'لو مكتوب، بيتحسب بدل النسبة'),
    percent(F.sellerPercent, 'sellerPercent', 'عمولة البايع %', 2, false),
    money(F.sellerAgreedAmount, 'sellerAgreedAmount', 'عمولة البايع مبلغ متفق عليه', 'IconCash', 'لو مكتوب، بيتحسب بدل النسبة'),
    percent(F.partnerSharePercent, 'partnerSharePercent', 'نصيب المكتب الشريك %', 1, true),
    percent(F.realtorSharePercent, 'realtorSharePercent', 'نصيب الوسيط %', 1, true),
    {
      universalIdentifier: F.notes,
      name: 'notes',
      type: FieldType.TEXT,
      label: 'ملاحظات',
      icon: 'IconNotes',
      isNullable: true,
      defaultValue: null,
    },
    money(F.buyerExpected, 'buyerExpected', 'المتوقع من المشتري', 'IconCash', DERIVED),
    money(F.buyerCollected, 'buyerCollected', 'اتحصّل من المشتري', 'IconCashBanknote', DERIVED),
    money(F.buyerUncollected, 'buyerUncollected', 'باقي على المشتري', 'IconCashOff', DERIVED),
    collection(F.buyerCollection, 'buyerCollection', 'تحصيل المشتري'),
    money(F.sellerExpected, 'sellerExpected', 'المتوقع من البايع', 'IconCash', DERIVED),
    money(F.sellerCollected, 'sellerCollected', 'اتحصّل من البايع', 'IconCashBanknote', DERIVED),
    money(F.sellerUncollected, 'sellerUncollected', 'باقي على البايع', 'IconCashOff', DERIVED),
    collection(F.sellerCollection, 'sellerCollection', 'تحصيل البايع'),
    money(F.commissionUncollected, 'commissionUncollected', 'العمولة الباقية', 'IconCashOff', DERIVED),
    collection(F.commissionCollection, 'commissionCollection', 'التحصيل'),
    money(F.depositAmount, 'depositAmount', 'العربون', 'IconWallet', DERIVED),
    {
      universalIdentifier: F.depositAt,
      name: 'depositAt',
      type: FieldType.DATE_TIME,
      label: 'العربون اتدفع يوم',
      description: DERIVED,
      icon: 'IconCalendarDollar',
      isNullable: true,
      defaultValue: null,
    },
    money(F.pricePerM2, 'pricePerM2', 'سعر المتر', 'IconRuler', DERIVED),
    {
      universalIdentifier: F.monthsToSell,
      name: 'monthsToSell',
      type: FieldType.NUMBER,
      label: 'اتباع في كام شهر',
      description: 'من يوم ما العرض اتعرض ليوم الاتفاق. ' + DERIVED,
      icon: 'IconHourglass',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 1 },
    },
    money(F.partnerShareAmount, 'partnerShareAmount', 'نصيب الشريك', 'IconBuildingStore', DERIVED),
    money(F.realtorShareAmount, 'realtorShareAmount', 'نصيب الوسيط', 'IconUserStar', DERIVED),
    {
      universalIdentifier: F.payments,
      name: 'payments',
      type: FieldType.RELATION,
      label: 'الدفعات',
      icon: 'IconCash',
      relationTargetObjectMetadataUniversalIdentifier: DEAL_PAYMENT.object,
      relationTargetFieldMetadataUniversalIdentifier: DEAL_PAYMENT.field.deal,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    ...arabicDefaultFields(F),
  ],
});
