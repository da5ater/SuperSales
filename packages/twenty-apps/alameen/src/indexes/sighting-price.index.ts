import { defineIndex } from 'twenty-sdk/define';

import { SIGHTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(SIGHTING, 'sighting.price', [{ field: SIGHTING.field.price, subFieldName: 'amountMicros' }]));
