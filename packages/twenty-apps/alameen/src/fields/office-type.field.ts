import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { OFFICE } from 'src/ids';

export default defineField({
  universalIdentifier: OFFICE.officeType,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.SELECT,
  name: 'officeType',
  label: 'النوع',
  icon: 'IconBuildingStore',
  isNullable: true,
  defaultValue: "'OFFICE'",
  options: options(OFFICE.officeType, [
    ['OFFICE', 'مكتب', 'blue'],
    ['DEVELOPER', 'مطور', 'purple'],
  ]),
});
