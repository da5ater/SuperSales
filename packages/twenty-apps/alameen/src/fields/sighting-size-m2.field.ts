import { defineField, FieldType, NumberDataType } from 'twenty-sdk/define';

import { SIGHTING, SIGHTING_B15 } from 'src/ids';

// The size the post gave, for a sighting with no Property (B15 slice 4). A linked Property's size wins over it.
export default defineField({
  universalIdentifier: SIGHTING_B15.sizeM2,
  objectUniversalIdentifier: SIGHTING.object,
  type: FieldType.NUMBER,
  name: 'sizeM2',
  label: 'المساحة م²',
  description: 'المساحة بالمتر المربع زي ما الإعلان كاتبها. مثال: ١٢٠',
  icon: 'IconRuler',
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
});
