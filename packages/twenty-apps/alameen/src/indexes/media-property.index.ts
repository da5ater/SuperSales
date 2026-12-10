import { defineIndex } from 'twenty-sdk/define';

import { MEDIA } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(MEDIA, 'media.property', [MEDIA.field.property]));
