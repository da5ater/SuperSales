import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { OFFICE } from 'src/ids';

// One choice instead of separate blocked and partner flags, so an office can never be both
// (Mohamed, 2026-12-08).
export default defineField({
  universalIdentifier: OFFICE.relationship,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.SELECT,
  name: 'relationship',
  label: 'العلاقة',
  description: 'علاقتنا بالمكتب (عادي أو شريك أو محظور). مثال: شريك',
  icon: 'IconHeartHandshake',
  isNullable: false,
  defaultValue: "'NONE'",
  options: options(OFFICE.relationship, [
    ['NONE', 'عادي', 'gray'],
    ['PARTNER', 'شريك', 'green'],
    ['BLOCKED', 'محظور', 'red'],
  ]),
});
