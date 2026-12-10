import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { MEDIA, PROPERTY, PROPERTY_B9 } from 'src/ids';

export default defineField({
  ...oneToMany(PROPERTY_B9.media, 'media', 'الوسائط', 'IconPhoto', { object: MEDIA.object, field: MEDIA.field.property }),
  objectUniversalIdentifier: PROPERTY.object,
});
