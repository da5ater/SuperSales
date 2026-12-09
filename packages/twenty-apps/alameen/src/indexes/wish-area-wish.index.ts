import { defineIndex } from 'twenty-sdk/define';

import { WISH_AREA } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(WISH_AREA, 'wishArea.wish', [WISH_AREA.field.wish]));
