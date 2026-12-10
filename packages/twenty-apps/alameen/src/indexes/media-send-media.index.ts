import { defineIndex } from 'twenty-sdk/define';

import { MEDIA_SEND } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(MEDIA_SEND, 'mediaSend.media', [MEDIA_SEND.field.media]));
