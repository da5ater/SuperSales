import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { egp } from 'src/fields';
import { PERSON } from 'src/ids';

// What a seller asks for before any Listing exists (Mohamed, 2026-12-09). Once listed, the Listing's
// صافي للمالك is the number that counts and this one stays as history.
export default defineField({
  ...egp,
  universalIdentifier: PERSON.priceWanted,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  name: 'priceWanted',
  label: 'السعر اللي عايزه',
  description: 'السعر اللي البايع عايزه قبل ما يتعمل عرض. مثال: ٢٬٥٠٠٬٠٠٠ جنيه',
  icon: 'IconCash',
});
