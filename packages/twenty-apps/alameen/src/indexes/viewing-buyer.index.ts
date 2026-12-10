import { defineIndex } from 'twenty-sdk/define';

import { VIEWING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(VIEWING, 'viewing.buyer', [VIEWING.field.buyer]));
