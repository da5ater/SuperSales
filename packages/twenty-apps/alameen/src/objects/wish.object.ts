import {
  defineObject,
  FieldType,
  NumberDataType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, options } from 'src/fields';
import { MATCH, PERSON, WISH, WISH_AREA } from 'src/ids';
import { PROPERTY_TYPES } from 'src/objects/property.object';

const F = WISH.field;

// What a buyer wants (طلب). A buyer can have several, each with its own budget; an installments wish whose
// down payment or years are empty uses the buyer's own from their lead (#60). Only an ACTIVE wish with at
// least one area matches anything.
export default defineObject({
  universalIdentifier: WISH.object,
  nameSingular: 'wish',
  namePlural: 'wishes',
  labelSingular: 'طلب',
  labelPlural: 'الطلبات',
  description: 'اللي المشتري عايزه: النوع والمنطقة والميزانية',
  icon: 'IconHeartSearch',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الطلب',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.buyer,
      name: 'buyer',
      type: FieldType.RELATION,
      label: 'المشتري',
      icon: 'IconUser',
      relationTargetObjectMetadataUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON.wishes,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'buyerId',
      },
    },
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'ACTIVE'",
      options: options(F.status, [
        ['ACTIVE', 'شغال', 'green'],
        ['PAUSED', 'متوقف', 'yellow'],
        ['FOUND', 'لقى', 'blue'],
        ['DROPPED', 'اتلغى', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.dealType,
      name: 'dealType',
      type: FieldType.SELECT,
      label: 'شراء ولا إيجار',
      description: 'إيجار: الميزانية في الشهر',
      icon: 'IconArrowsLeftRight',
      isNullable: false,
      defaultValue: "'SALE'",
      options: options(F.dealType, [
        ['SALE', 'شراء', 'blue'],
        ['RENT', 'إيجار', 'purple'],
      ]),
    },
    {
      // Empty means any type.
      universalIdentifier: F.propertyTypes,
      name: 'propertyTypes',
      type: FieldType.MULTI_SELECT,
      label: 'النوع',
      description: 'فاضي يعني أي نوع',
      icon: 'IconHome',
      isNullable: true,
      defaultValue: null,
      options: options(F.propertyTypes, PROPERTY_TYPES),
    },
    {
      universalIdentifier: F.wishAreas,
      name: 'wishAreas',
      type: FieldType.RELATION,
      label: 'المناطق',
      icon: 'IconMap',
      relationTargetObjectMetadataUniversalIdentifier: WISH_AREA.object,
      relationTargetFieldMetadataUniversalIdentifier: WISH_AREA.field.wish,
      // A plain list of WishArea rows. Twenty 2.9 cannot install a junction setting (showing the areas
      // themselves) together with the junction object: its runner looks up WishArea.area before creating it.
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      ...egp,
      universalIdentifier: F.budgetMin,
      name: 'budgetMin',
      label: 'الميزانية من',
      icon: 'IconCashBanknote',
    },
    {
      ...egp,
      universalIdentifier: F.budgetMax,
      name: 'budgetMax',
      label: 'الميزانية لحد',
      description: 'العروض لحد ١٠٪ فوقها بتظهر "فوق الميزانية"',
      icon: 'IconCashBanknote',
    },
    {
      universalIdentifier: F.paymentMode,
      name: 'paymentMode',
      type: FieldType.SELECT,
      label: 'كاش ولا تقسيط',
      icon: 'IconCreditCard',
      isNullable: false,
      defaultValue: "'EITHER'",
      options: options(F.paymentMode, [
        ['CASH', 'كاش', 'green'],
        ['INSTALLMENTS', 'تقسيط', 'orange'],
        ['EITHER', 'الاتنين', 'gray'],
      ]),
    },
    {
      ...egp,
      universalIdentifier: F.downPaymentMax,
      name: 'downPaymentMax',
      label: 'أقصى مقدم',
      icon: 'IconWallet',
    },
    {
      universalIdentifier: F.installmentYearsMin,
      name: 'installmentYearsMin',
      type: FieldType.NUMBER,
      label: 'أقل سنين تقسيط',
      icon: 'IconCalendarRepeat',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    {
      universalIdentifier: F.moveInBy,
      name: 'moveInBy',
      type: FieldType.DATE,
      label: 'عايز يسكن قبل',
      icon: 'IconCalendarEvent',
      isNullable: true,
      defaultValue: null,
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
    {
      universalIdentifier: F.matches,
      name: 'matches',
      type: FieldType.RELATION,
      label: 'مطابقات',
      icon: 'IconArrowsJoin',
      relationTargetObjectMetadataUniversalIdentifier: MATCH.object,
      relationTargetFieldMetadataUniversalIdentifier: MATCH.field.wish,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    ...arabicDefaultFields(F),
  ],
});
