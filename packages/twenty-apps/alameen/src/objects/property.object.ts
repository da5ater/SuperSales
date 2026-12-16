import {
  defineObject,
  FieldType,
  NumberDataType,
  OnDeleteAction,
  RelationType,
} from 'twenty-sdk/define';

import { arabicDefaultFields, egp, type ObjectField, options } from 'src/fields';
import { AREA, DEAL, LISTING, OPS_EVENT, PROPERTY, SIGHTING, VIEWING } from 'src/ids';

const F = PROPERTY.field;

// Also the choices of a Wish's propertyTypes, so a wish names types by the same keys.
export const PROPERTY_TYPES = [
  ['APARTMENT', 'شقة', 'blue'],
  ['HOUSE', 'بيت', 'turquoise'],
  ['BUILDING_LAND', 'أرض مباني', 'orange'],
  ['AGRICULTURAL_LAND', 'أرض زراعية', 'green'],
  ['SHOP', 'محل', 'purple'],
  ['BUILDING', 'عمارة', 'sky'],
  ['FACTORY', 'مصنع', 'gray'],
] as const;

// Also what the realtor line reads from a realtor's text and shows on its summary card.
export const LICENCE_STATUSES = [
  ['LICENSED', 'رخصة', 'green'],
  ['INSIDE_LICENCE', 'داخل الرخصة', 'turquoise'],
  ['RECONCILED', 'خالصة التصالح', 'green'],
  ['URBAN_BOUNDARY', 'حيز عمراني', 'sky'],
  ['REMOVAL_ORDER', 'رخصة إزالة', 'red'],
  ['NONE', 'بدون ترخيص', 'gray'],
] as const;
export const FINISHINGS = [
  ['ON_BRICK', 'على الطوب', 'gray'],
  ['HALF', 'نص تشطيب', 'orange'],
  ['THREE_QUARTERS', 'تلت تربع', 'yellow'],
  ['LUX', 'لوكس', 'sky'],
  ['SUPER_LUX', 'سوبر لوكس', 'blue'],
  ['ULTRA_LUX', 'ألترا لوكس', 'purple'],
  ['KEY_READY', 'ع المفتاح', 'turquoise'],
  ['FIRST_OCCUPANT', 'أول ساكن / غير مجروحة', 'green'],
] as const;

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

// Five decimals of a degree is about one metre.
const coordinate = (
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
  universalSettings: { dataType: NumberDataType.FLOAT, decimals: 5 },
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
      options: options(F.propertyType, PROPERTY_TYPES),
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
    // The GPS pin as two numbers, not an ADDRESS field: Twenty's address input has no lat/lng boxes and
    // fills them only from Google Places, which this stack does not enable.
    coordinate(F.latitude, 'latitude', 'خط العرض', 'IconCurrentLocation'),
    coordinate(F.longitude, 'longitude', 'خط الطول', 'IconWorld'),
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
      options: options(F.licenceStatus, LICENCE_STATUSES),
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
      // Empty means nobody has checked the papers yet.
      universalIdentifier: F.papersCheckedAt,
      name: 'papersCheckedAt',
      type: FieldType.DATE_TIME,
      label: 'راجعنا الورق يوم',
      icon: 'IconFileCertificate',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.papersCheckedBy,
      name: 'papersCheckedBy',
      type: FieldType.SELECT,
      label: 'مين راجع',
      icon: 'IconUserCheck',
      isNullable: true,
      options: options(F.papersCheckedBy, [
        ['MOHAMED', 'محمد', 'blue'],
        ['DAD', 'الحاج', 'green'],
        ['BROTHER', 'الأخ', 'orange'],
      ]),
    },
    {
      // The papers we saw with our own eyes, named as Desouk sellers and buyers name them.
      universalIdentifier: F.papersSeen,
      name: 'papersSeen',
      type: FieldType.MULTI_SELECT,
      label: 'الورق اللي شفناه',
      icon: 'IconFiles',
      isNullable: true,
      options: options(F.papersSeen, [
        ['REGISTERED_CONTRACT', 'عقد مسجل', 'green'],
        ['PRELIMINARY_CONTRACT', 'عقد ابتدائي', 'yellow'],
        ['LICENCE', 'رخصة', 'turquoise'],
        ['RECONCILIATION', 'التصالح', 'sky'],
        ['POWER_OF_ATTORNEY', 'توكيل', 'purple'],
        ['UTILITY_RECEIPTS', 'إيصالات المرافق', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.finishing,
      name: 'finishing',
      type: FieldType.SELECT,
      label: 'التشطيب',
      icon: 'IconPaint',
      isNullable: true,
      options: options(F.finishing, FINISHINGS),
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
      universalIdentifier: F.marketStatus,
      name: 'marketStatus',
      type: FieldType.SELECT,
      label: 'حالته في السوق',
      icon: 'IconSpeakerphone',
      isNullable: true,
      options: options(F.marketStatus, [
        ['ON_SALE', 'معروض للبيع', 'green'],
        ['SIGN_ONLY', 'يافطة بس', 'yellow'],
        ['UNFINISHED', 'تحت الإنشاء', 'gray'],
      ]),
    },
    // Our free price check. The gap to the asking price and the comparables are derived by a job, not stored here.
    { ...egp, universalIdentifier: F.ourEstimate, name: 'ourEstimate', label: 'تقديرنا', description: 'سعر البيع الإجمالي حسب فحص السعر', icon: 'IconCalculator' },
    {
      // Derived: written only by the nightly area roll-up (area median per m² × size). Never typed by hand.
      ...egp,
      universalIdentifier: F.marketEstimate,
      name: 'marketEstimate',
      label: 'سعر السوق التقديري',
      description: 'محسوب كل ليلة: متوسط سعر المتر في المنطقة × المساحة. متكتبوش بإيدك',
      icon: 'IconChartArrows',
    },
    {
      universalIdentifier: F.ourEstimateAt,
      name: 'ourEstimateAt',
      type: FieldType.DATE_TIME,
      label: 'اتقدر يوم',
      icon: 'IconCalendarStats',
      isNullable: true,
      defaultValue: null,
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
    {
      universalIdentifier: F.opsEvents,
      name: 'opsEvents',
      type: FieldType.RELATION,
      label: 'الأحداث',
      icon: 'IconBolt',
      relationTargetObjectMetadataUniversalIdentifier: OPS_EVENT.object,
      relationTargetFieldMetadataUniversalIdentifier: OPS_EVENT.field.property,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      universalIdentifier: F.deals,
      name: 'deals',
      type: FieldType.RELATION,
      label: 'الصفقات',
      icon: 'IconHomeDollar',
      relationTargetObjectMetadataUniversalIdentifier: DEAL.object,
      relationTargetFieldMetadataUniversalIdentifier: DEAL.field.property,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      universalIdentifier: F.viewings,
      name: 'viewings',
      type: FieldType.RELATION,
      label: 'المعاينات',
      icon: 'IconEye',
      relationTargetObjectMetadataUniversalIdentifier: VIEWING.object,
      relationTargetFieldMetadataUniversalIdentifier: VIEWING.field.property,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    ...arabicDefaultFields(F),
  ],
});
