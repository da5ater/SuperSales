import { defineIndex } from 'twenty-sdk/define';

import { LISTING, LISTING_B9 } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(LISTING, 'listing.viviaReady', [LISTING_B9.viviaReady]));
