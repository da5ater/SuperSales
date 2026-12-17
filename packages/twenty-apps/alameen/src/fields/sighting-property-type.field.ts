import { defineField, FieldType } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PROPERTY_TYPES } from 'src/fields/property-types';
import { SIGHTING, SIGHTING_B15 } from 'src/ids';

// What a sighting with no Property offers (B15 slice 4). A linked Property's type wins over it when matching.
export default defineField({
  universalIdentifier: SIGHTING_B15.propertyType,
  objectUniversalIdentifier: SIGHTING.object,
  type: FieldType.SELECT,
  name: 'propertyType',
  label: 'نوع العقار',
  description: 'نوع العقار اللي في الإعلان. مثال: شقة',
  icon: 'IconHome',
  isNullable: true,
  defaultValue: null,
  options: options(SIGHTING_B15.propertyType, PROPERTY_TYPES),
});
