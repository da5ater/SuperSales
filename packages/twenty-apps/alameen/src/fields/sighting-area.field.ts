import { defineField, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import { AREA, AREA_B15, SIGHTING, SIGHTING_B15 } from 'src/ids';

// Where a sighting with no Property is (B15 slice 4). A linked Property's area wins over it when matching.
export default defineField({
  universalIdentifier: SIGHTING_B15.area,
  objectUniversalIdentifier: SIGHTING.object,
  type: FieldType.RELATION,
  name: 'area',
  label: 'المنطقة',
  description: 'المنطقة اللي الإعلان بيقول إن العقار فيها. مثال: التجمع الخامس',
  icon: 'IconMap',
  relationTargetObjectMetadataUniversalIdentifier: AREA.object,
  relationTargetFieldMetadataUniversalIdentifier: AREA_B15.sightings,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'areaId',
  },
});
