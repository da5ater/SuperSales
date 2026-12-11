import { defineIndex } from 'twenty-sdk/define';

import { AREA } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(AREA, 'area.ring', [AREA.field.ring]));
