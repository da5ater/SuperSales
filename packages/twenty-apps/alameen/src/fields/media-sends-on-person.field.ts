import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { MEDIA_SEND, PERSON_B9 } from 'src/ids';

export default defineField({
  ...oneToMany(PERSON_B9.mediaSends, 'mediaSends', 'الملفات اللي اتبعتله', 'IconSend', 'الملفات اللي اتبعتت للشخص. مثال: مطبخ ١ على واتساب', { object: MEDIA_SEND.object, field: MEDIA_SEND.field.person }),
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
});
