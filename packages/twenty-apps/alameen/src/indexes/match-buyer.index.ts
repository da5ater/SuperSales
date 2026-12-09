import { defineIndex } from 'twenty-sdk/define';

import { MATCH } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(MATCH, 'match.buyer', [MATCH.field.buyer]));
