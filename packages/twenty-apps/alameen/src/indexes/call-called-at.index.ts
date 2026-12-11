import { defineIndex } from 'twenty-sdk/define';

import { CALL } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// كل المكالمات sorts by it.
export default defineIndex(indexOn(CALL, 'call.calledAt', [CALL.field.calledAt]));
