import {
  defineField,
  FieldType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { AREA, OFFICE } from 'src/ids';

export default defineField({
  universalIdentifier: OFFICE.area,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.RELATION,
  name: 'area',
  label: 'المنطقة',
  description: 'المنطقة اللي المكتب فيها. مثال: الحي الشرقي',
  icon: 'IconMap',
  relationTargetObjectMetadataUniversalIdentifier: AREA.object,
  relationTargetFieldMetadataUniversalIdentifier: AREA.field.offices,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'areaId',
  },
});
