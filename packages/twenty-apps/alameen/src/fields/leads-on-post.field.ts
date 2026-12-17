import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { PERSON_B11, POST, POST_B11 } from 'src/ids';

export default defineField({
  ...oneToMany(POST_B11.leads, 'leads', 'العملاء اللي جم منه', 'IconUsers', {
    object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
    field: PERSON_B11.sourcePost,
  }),
  objectUniversalIdentifier: POST.object,
});
