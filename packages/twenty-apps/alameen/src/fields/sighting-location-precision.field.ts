import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { SIGHTING, SIGHTING_B15 } from 'src/ids';

// How precisely a sighting is placed (#80). group-sort writes AREA or UNKNOWN; empty on a hand-entered sighting,
// whose Property says where it is.
export default defineField({
  universalIdentifier: SIGHTING_B15.locationPrecision,
  objectUniversalIdentifier: SIGHTING.object,
  type: FieldType.SELECT,
  name: 'locationPrecision',
  label: 'دقة المكان',
  description: 'الإعلان حدد المكان لحد فين: العقار نفسه، الشارع، المنطقة، النطاق، أو مش معروف. مثال: المنطقة',
  icon: 'IconMapPin',
  isNullable: true,
  defaultValue: null,
  options: options(SIGHTING_B15.locationPrecision, [
    ['PROPERTY', 'العقار نفسه', 'green'],
    ['STREET', 'الشارع', 'turquoise'],
    ['AREA', 'المنطقة', 'blue'],
    ['RING', 'النطاق', 'orange'],
    ['UNKNOWN', 'مش معروف', 'gray'],
  ]),
});
