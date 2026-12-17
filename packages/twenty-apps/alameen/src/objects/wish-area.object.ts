import { defineObject, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import { arabicDefaultFields } from 'src/fields';
import { AREA, WISH, WISH_AREA } from 'src/ids';

const F = WISH_AREA.field;

// One area of a Wish. The Wish page shows the areas through it; nobody opens a WishArea by itself.
export default defineObject({
  universalIdentifier: WISH_AREA.object,
  nameSingular: 'wishArea',
  namePlural: 'wishAreas',
  labelSingular: 'منطقة طلب',
  labelPlural: 'مناطق الطلبات',
  description: 'منطقة من مناطق طلب',
  icon: 'IconMap',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الاسم',
      description: 'اسم منطقة الطلب، بيتكتب لوحده. مثال: طلب أحمد ← الحي الشرقي',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.wish,
      name: 'wish',
      type: FieldType.RELATION,
      label: 'الطلب',
      description: 'الطلب اللي المنطقة دي بتاعته. مثال: طلب أحمد، شقة ٣ أوض',
      icon: 'IconHeartSearch',
      relationTargetObjectMetadataUniversalIdentifier: WISH.object,
      relationTargetFieldMetadataUniversalIdentifier: WISH.field.wishAreas,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.CASCADE,
        joinColumnName: 'wishId',
      },
    },
    {
      universalIdentifier: F.area,
      name: 'area',
      type: FieldType.RELATION,
      label: 'المنطقة',
      description: 'المنطقة اللي المشتري عايزها. مثال: الحي الشرقي',
      icon: 'IconMap',
      relationTargetObjectMetadataUniversalIdentifier: AREA.object,
      relationTargetFieldMetadataUniversalIdentifier: AREA.field.wishAreas,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.CASCADE,
        joinColumnName: 'areaId',
      },
    },
    ...arabicDefaultFields(F),
  ],
});
