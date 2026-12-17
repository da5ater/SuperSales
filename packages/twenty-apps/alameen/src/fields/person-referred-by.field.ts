import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { manyToOne } from 'src/fields';
import { PERSON_B67 } from 'src/ids';

const PERSON = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// The person who sent this lead to us; their list of everyone they sent is referrals.
export default defineField({
  ...manyToOne(PERSON_B67.referredBy, 'referredBy', 'جه عن طريق', 'IconUserShare', 'الشخص اللي بعتلنا الشخص ده. مثال: محمود', { object: PERSON, field: PERSON_B67.referrals }),
  objectUniversalIdentifier: PERSON,
});
