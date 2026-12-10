import { defineIndex } from 'twenty-sdk/define';

import { CALL } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(CALL, 'call.person', [CALL.field.person]));
