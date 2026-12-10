import { defineIndex } from 'twenty-sdk/define';

import { LISTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(LISTING, 'listing.sourcedBy', [LISTING.field.sourcedBy]));
