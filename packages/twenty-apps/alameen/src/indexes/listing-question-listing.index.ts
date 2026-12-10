import { defineIndex } from 'twenty-sdk/define';

import { LISTING_QUESTION } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(LISTING_QUESTION, 'listingQuestion.listing', [LISTING_QUESTION.field.listing]));
