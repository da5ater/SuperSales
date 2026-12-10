import { defineIndex } from 'twenty-sdk/define';

import { MEDIA_SEND } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// The delivery webhook's idempotency key: one row per sent message.
export default defineIndex(indexOn(MEDIA_SEND, 'mediaSend.externalMessageId', [MEDIA_SEND.field.externalMessageId], true));
