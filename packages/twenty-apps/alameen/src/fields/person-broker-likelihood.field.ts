import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// Derived: written only by the broker jobs (src/jobs/broker.ts) from the different properties this person
// posted in the last year. Never typed by hand.
export default defineField({
  universalIdentifier: PERSON.brokerLikelihood,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'brokerLikelihood',
  label: 'احتمال سمسار',
  description: 'محسوب: متكتبش فيه. ٣ عقارات مختلفة أو أكتر عالي، ٢ متوسط، ١ ضعيف. مثال: عالي',
  icon: 'IconUserExclamation',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.brokerLikelihood, [
    ['HIGH', 'عالي', 'red'],
    ['MEDIUM', 'متوسط', 'orange'],
    ['LOW', 'ضعيف', 'gray'],
  ]),
});
