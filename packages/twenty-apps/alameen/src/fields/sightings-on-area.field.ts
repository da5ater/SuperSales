import { defineField, FieldType, RelationType } from 'twenty-sdk/define';

import { AREA, AREA_B15, SIGHTING, SIGHTING_B15 } from 'src/ids';

// The sightings placed in an Area without a Property (B15 slice 4): its own file, so area.object.ts stays.
export default defineField({
  universalIdentifier: AREA_B15.sightings,
  objectUniversalIdentifier: AREA.object,
  type: FieldType.RELATION,
  name: 'sightings',
  label: 'ظهورات فيها',
  description: 'إعلانات الجروبات اللي ظهرت في المنطقة دي من غير عقار معروف. مثال: شقة ١٢٠ متر للبيع',
  icon: 'IconEye',
  relationTargetObjectMetadataUniversalIdentifier: SIGHTING.object,
  relationTargetFieldMetadataUniversalIdentifier: SIGHTING_B15.area,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
