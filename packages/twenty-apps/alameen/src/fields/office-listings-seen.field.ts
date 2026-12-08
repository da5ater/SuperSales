import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OFFICE } from 'src/ids';

export default defineField({
  // Derived: written only by the nightly market job from sightings. Never typed by hand.
  universalIdentifier: OFFICE.listingsSeen,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.NUMBER,
  name: 'listingsSeen',
  label: 'ظهورات شفناها',
  description: 'محسوب كل ليلة: عدد الظهورات اللي نزلها سماسرة المكتب',
  icon: 'IconEye',
  isNullable: true,
  defaultValue: null,
});
