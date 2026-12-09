import { defineIndex } from 'twenty-sdk/define';

import { LISTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// The five-minute match job reads listings changed since its last window.
export default defineIndex(indexOn(LISTING, 'listing.updatedAt', [LISTING.field.updatedAt]));
