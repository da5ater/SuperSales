import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { PERSON } from 'src/ids';

// A person's decision about who this is: an outside broker, not one, or a realtor working with us (#36, #89).
// Empty means nobody decided yet. Only a person sets it: the broker jobs write احتمال سمسار and never this,
// so a decision is never overwritten. One choice, so nobody is both a broker and our realtor.
export default defineField({
  universalIdentifier: PERSON.brokerStatus,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'brokerStatus',
  label: 'سمسار؟',
  description: 'فاضي يعني لسه محدش قرر. مثال: سمسار',
  icon: 'IconUserQuestion',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.brokerStatus, [
    ['BROKER', 'سمسار', 'red'],
    ['NOT_BROKER', 'مش سمسار', 'green'],
    ['OUR_REALTOR', 'وسيط معانا', 'purple'],
  ]),
});
