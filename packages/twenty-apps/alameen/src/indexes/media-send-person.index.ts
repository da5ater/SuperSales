import { defineIndex } from 'twenty-sdk/define';

import { MEDIA_SEND } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(MEDIA_SEND, 'mediaSend.person', [MEDIA_SEND.field.person]));
