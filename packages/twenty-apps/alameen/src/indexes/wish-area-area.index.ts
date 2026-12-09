import { defineIndex } from 'twenty-sdk/define';

import { WISH_AREA } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(WISH_AREA, 'wishArea.area', [WISH_AREA.field.area]));
