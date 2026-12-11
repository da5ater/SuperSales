import { defineObject, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { arabicDefaultFields, egp, options } from 'src/fields';
import { AREA, OFFICE, PROPERTY, WISH_AREA } from 'src/ids';

export default defineObject({
  universalIdentifier: AREA.object,
  nameSingular: 'area',
  namePlural: 'areas',
  labelSingular: 'منطقة',
  labelPlural: 'المناطق',
  description: 'مكان في دسوق أو حواليها',
  icon: 'IconMap',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: AREA.field.name,
  fields: [
    {
      universalIdentifier: AREA.field.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الاسم',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: AREA.field.ring,
      name: 'ring',
      type: FieldType.SELECT,
      label: 'النطاق',
      icon: 'IconCircles',
      isNullable: false,
      defaultValue: "'DESOUK_CITY'",
      options: options(AREA.field.ring, [
        ['DESOUK_CITY', 'مدينة دسوق', 'blue'],
        ['VILLAGE', 'قرية', 'green'],
        ['GOVERNORATE', 'باقي المحافظة', 'gray'],
      ]),
    },
    {
      // Derived: written only by the nightly roll-up from sightings. Never typed by hand.
      ...egp,
      universalIdentifier: AREA.field.medianPricePerM2,
      name: 'medianPricePerM2',
      label: 'متوسط سعر المتر',
      description: 'محسوب كل ليلة: الوسيط لأسعار البيع للمتر في آخر ١٨٠ يوم. الإيجار مش بيتحسب',
      icon: 'IconChartLine',
    },
    {
      universalIdentifier: AREA.field.properties,
      name: 'properties',
      type: FieldType.RELATION,
      label: 'العقارات',
      icon: 'IconBuildingCommunity',
      relationTargetObjectMetadataUniversalIdentifier: PROPERTY.object,
      relationTargetFieldMetadataUniversalIdentifier: PROPERTY.field.area,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      universalIdentifier: AREA.field.offices,
      name: 'offices',
      type: FieldType.RELATION,
      label: 'المكاتب',
      icon: 'IconBuildingStore',
      relationTargetObjectMetadataUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: OFFICE.area,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    {
      universalIdentifier: AREA.field.wishAreas,
      name: 'wishAreas',
      type: FieldType.RELATION,
      label: 'طلبات فيها',
      icon: 'IconHeartSearch',
      relationTargetObjectMetadataUniversalIdentifier: WISH_AREA.object,
      relationTargetFieldMetadataUniversalIdentifier: WISH_AREA.field.area,
      universalSettings: { relationType: RelationType.ONE_TO_MANY },
    },
    ...arabicDefaultFields(AREA.field),
  ],
});
