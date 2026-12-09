import { defineIndex } from 'twenty-sdk/define';

import { WISH } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(WISH, 'wish.status', [WISH.field.status]));
