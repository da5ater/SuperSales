import { defineIndex } from 'twenty-sdk/define';

import { LISTING_SHARE } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(LISTING_SHARE, 'listingShare.office', [LISTING_SHARE.field.office]));
