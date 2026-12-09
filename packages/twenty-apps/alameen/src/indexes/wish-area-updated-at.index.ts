import { defineIndex } from 'twenty-sdk/define';

import { WISH_AREA } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// The five-minute match job reads areas added to wishes since its last window.
export default defineIndex(indexOn(WISH_AREA, 'wishArea.updatedAt', [WISH_AREA.field.updatedAt]));
