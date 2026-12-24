import { defineIndex } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(VIEWING, 'viewing.slotKey', [uid('viewing.slotKey')], true));
