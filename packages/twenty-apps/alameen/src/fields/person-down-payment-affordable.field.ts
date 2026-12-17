import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { egp } from 'src/fields';
import { PERSON_B60 } from 'src/ids';

// The most the buyer can put down (#60). Matching reads it for an installments wish whose own أقصى مقدم is
// empty (src/jobs/match-run.ts).
export default defineField({
  ...egp,
  universalIdentifier: PERSON_B60.downPaymentAffordable,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  name: 'downPaymentAffordable',
  label: 'مقدم يقدر عليه',
  description: 'أقصى مقدم المشتري يقدر عليه. مثال: ٥٠٠٬٠٠٠ جنيه',
  icon: 'IconWallet',
});
