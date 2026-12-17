import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { PERSON_B67 } from 'src/ids';

const PERSON = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

export default defineField({
  ...oneToMany(PERSON_B67.referrals, 'referrals', 'رشّح لنا', 'IconUsersPlus', 'الأشخاص اللي الشخص ده رشّحهم لنا. مثال: أحمد', { object: PERSON, field: PERSON_B67.referredBy }),
  objectUniversalIdentifier: PERSON,
});
