import { defineIndex } from 'twenty-sdk/define';

import { LISTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(LISTING, 'listing.askingPrice', [LISTING.field.dealType, { field: LISTING.field.askingPrice, subFieldName: 'amountMicros' }]));
