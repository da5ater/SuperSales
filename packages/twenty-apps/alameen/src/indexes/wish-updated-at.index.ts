import { defineIndex } from 'twenty-sdk/define';

import { WISH } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// The five-minute match job reads wishes changed since its last window.
export default defineIndex(indexOn(WISH, 'wish.updatedAt', [WISH.field.updatedAt]));
