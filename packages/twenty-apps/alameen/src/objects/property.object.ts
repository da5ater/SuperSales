import {
  defineObject,
  FieldType,
  NumberDataType,
  OnDeleteAction,
  RelationType,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, type ObjectField, options } from 'src/fields';
import { AREA, LISTING, PROPERTY, SIGHTING } from 'src/ids';

const F = PROPERTY.field;

const flag = (
  universalIdentifier: string,
  name: string,
  label: string,
  icon: string,
): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.BOOLEAN,
  label,
  icon,
  isNullable: false,
  defaultValue: false,
});

const integer = (
  universalIdentifier: string,
  name: string,
  label: string,
  icon: string,
): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER,
  label,
  icon,
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
});

// The real flat, house, land or shop, entered once. What the market says about it (prices, who
// posted it) is a Sighting; our own offer on it is a Listing. Facts we may not know are nullable
// selects with no default: empty means unknown.
//
// The four proofs buyers look for are not stored as flags, because each has a richer source field
// a flag could contradict. They are filters on those fields (the الضمانات الأربعة view):
// licensed = licenceStatus in LICENSED, RECONCILED, URBAN_BOUNDARY; all meters = the three meter
// flags; lift works = lift WORKS; ready to move in = readyToMoveIn.
export default defineObject({
  universalIdentifier: PROPERTY.object,
  nameSingular: 'property',
  namePlural: 'properties',
  labelSingular: 'عقار',
  labelPlural: 'العقارات',
  description: 'العقار الحقيقي، بيتسجل مرة واحدة',
  icon: 'IconBuildingCommunity',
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
      universalIdentifier: F.propertyType,
      name: 'propertyType',
      type: FieldType.SELECT,
      label: 'النوع',
      icon: 'IconHome',
      isNullable: false,
      defaultValue: "'APARTMENT'",
      options: options(F.propertyType, [
        ['APARTMENT', 'شقة', 'blue'],
        ['HOUSE', 'بيت', 'turquoise'],
        ['BUILDING_LAND', 'أرض مباني', 'orange'],
        ['AGRICULTURAL_LAND', 'أرض زراعية', 'green'],
        ['SHOP', 'محل', 'purple'],
        ['BUILDING', 'عمارة', 'sky'],
        ['FACTORY', 'مصنع', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.area,
      name: 'area',
      type: FieldType.RELATION,
      label: 'المنطقة',
      icon: 'IconMap',
      relationTargetObjectMetadataUniversalIdentifier: AREA.object,
      relationTargetFieldMetadataUniversalIdentifier: AREA.field.properties,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'areaId',
      },
    },
    {
      universalIdentifier: F.street,
      name: 'street',
      type: FieldType.TEXT,
      label: 'الشارع',
      icon: 'IconRoad',
      isNullable: true,
      defaultValue: null,
    },
    flag(F.onMainStreet, 'onMainStreet', 'على شارع رئيسي', 'IconRoadSign'),
    flag(F.isCorner, 'isCorner', 'ناصية', 'IconBorderCorners'),
    integer(F.sizeM2, 'sizeM2', 'المساحة (م²)', 'IconRuler'),
    integer(F.rooms, 'rooms', 'الأوض', 'IconBed'),
    {
      universalIdentifier: F.receptionLayout,
      name: 'receptionLayout',
      type: FieldType.SELECT,
      label: 'الريسبشن',
      icon: 'IconSofa',
      isNullable: true,
      options: options(F.receptionLayout, [
        ['ONE_PIECE', 'قطعة', 'gray'],
        ['TWO_PIECES', 'قطعتين', 'blue'],
        ['THREE_PIECES', '٣ قطع', 'green'],
      ]),
    },
    integer(F.floor, 'floor', 'الدور (٠ = أرضي)', 'IconStairs'),
    // The selling point is "not the top floor": store the fact, say the negation in copy.
    flag(F.isTopFloor, 'isTopFloor', 'الدور الأخير', 'IconStairsUp'),
    {
      universalIdentifier: F.landShareM2,
      name: 'landShareM2',
      type: FieldType.NUMBER,
      label: 'حصة في الأرض (م²)',
      icon: 'IconRuler2',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 1 },
    },
    {
      universalIdentifier: F.views,
      name: 'views',
      type: FieldType.MULTI_SELECT,
      label: 'الإطلالة',
      icon: 'IconEye',
      isNullable: true,
      options: options(F.views, [
        ['NILE_DIRECT', 'نيل مباشر', 'sky'],
        ['OPEN', 'مفتوحة', 'green'],
      ]),
    },
    {
      universalIdentifier: F.licenceStatus,
      name: 'licenceStatus',
      type: FieldType.SELECT,
      label: 'الترخيص',
      icon: 'IconLicense',
      isNullable: true,
      options: options(F.licenceStatus, [
        ['LICENSED', 'رخصة', 'green'],
        ['INSIDE_LICENCE', 'داخل الرخصة', 'turquoise'],
        ['RECONCILED', 'خالصة التصالح', 'green'],
        ['URBAN_BOUNDARY', 'حيز عمراني', 'sky'],
        ['REMOVAL_ORDER', 'رخصة إزالة', 'red'],
        ['NONE', 'بدون ترخيص', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.titleHolder,
      name: 'titleHolder',
      type: FieldType.TEXT,
      label: 'باسم مين',
      icon: 'IconUserCheck',
      isNullable: true,
      defaultValue: null,
    },
    {
      // Empty means nobody else has to agree; no separate flag to fall out of sync.
      universalIdentifier: F.coOwners,
      name: 'coOwners',
      type: FieldType.TEXT,
      label: 'ورثة أو شركاء لازم يوافقوا',
      icon: 'IconUsers',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.finishing,
      name: 'finishing',
      type: FieldType.SELECT,
      label: 'التشطيب',
      icon: 'IconPaint',
      isNullable: true,
      options: options(F.finishing, [
        ['ON_BRICK', 'على الطوب', 'gray'],
        ['HALF', 'نص تشطيب', 'orange'],
        ['THREE_QUARTERS', 'تلت تربع', 'yellow'],
        ['LUX', 'لوكس', 'sky'],
        ['SUPER_LUX', 'سوبر لوكس', 'blue'],
        ['ULTRA_LUX', 'ألترا لوكس', 'purple'],
        ['KEY_READY', 'ع المفتاح', 'turquoise'],
        ['FIRST_OCCUPANT', 'أول ساكن / غير مجروحة', 'green'],
      ]),
    },
    flag(F.isNewTower, 'isNewTower', 'برج جديد', 'IconBuildingSkyscraper'),
    {
      universalIdentifier: F.lift,
      name: 'lift',
      type: FieldType.SELECT,
      label: 'الأسانسير',
      icon: 'IconElevator',
      isNullable: true,
      options: options(F.lift, [
        ['NONE', 'مفيش', 'gray'],
        ['WORKS', 'شغال', 'green'],
        ['NOT_WORKING', 'عطلان', 'red'],
      ]),
    },
    flag(F.ownersAssociation, 'ownersAssociation', 'اتحاد ملاك', 'IconUsersGroup'),
    // Three flags, not one multi-select: "all meters" must be an AND filter.
    flag(F.hasElectricityMeter, 'hasElectricityMeter', 'عداد كهربا', 'IconBolt'),
    flag(F.hasWaterMeter, 'hasWaterMeter', 'عداد مية', 'IconDroplet'),
    flag(F.hasGasMeter, 'hasGasMeter', 'عداد غاز', 'IconFlame'),
    flag(F.readyToMoveIn, 'readyToMoveIn', 'جاهز للسكن', 'IconKey'),
    {
      universalIdentifier: F.furnishing,
      name: 'furnishing',
      type: FieldType.SELECT,
      label: 'الفرش',
      icon: 'IconArmchair',
      isNullable: true,
      options: options(F.furnishing, [
        ['APPLIANCES', 'بالأجهزة', 'blue'],
        ['FURNISHED', 'مفروشة', 'green'],
      ]),
    },
    {
      // A value means "rented now"; no separate isRented flag, so rented-without-rent cannot be stored.
      ...egp,
      universalIdentifier: F.monthlyRent,
      name: 'monthlyRent',
      label: 'الإيجار الحالي',
      icon: 'IconReceipt',
    },
    flag(F.immediateHandover, 'immediateHandover', 'استلام فوري', 'IconCalendarCheck'),
    {
      universalIdentifier: F.purpose,
      name: 'purpose',
      type: FieldType.SELECT,
      label: 'سكن ولا استثمار',
      icon: 'IconTarget',
      isNullable: true,
      options: options(F.purpose, [
        ['LIVING', 'سكن', 'blue'],
        ['INVESTMENT', 'استثمار', 'orange'],
      ]),
    },
    {
      universalIdentifier: F.notes,
      name: 'notes',
      type: FieldType.RICH_TEXT,
      label: 'ملاحظات',
      icon: 'IconNotes',
      isNullable: true,
    },
    {
      universalIdentifier: F.sightings,
      name: 'sightings',
      type: FieldType.RELATION,
      label: 'الظهورات',
      icon: 'IconEye',
      relationTargetObjectMetadataUniversalIdentifier: SIGHTING.object,
      relationTargetFieldMetadataUniversalIdentifier: SIGHTING.field.property,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      universalIdentifier: F.listings,
      name: 'listings',
      type: FieldType.RELATION,
      label: 'عروضنا',
      icon: 'IconTag',
      relationTargetObjectMetadataUniversalIdentifier: LISTING.object,
      relationTargetFieldMetadataUniversalIdentifier: LISTING.field.property,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    ...arabicDefaultFields(F),
  ],
});
