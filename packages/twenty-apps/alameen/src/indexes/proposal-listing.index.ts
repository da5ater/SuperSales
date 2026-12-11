import { defineIndex } from 'twenty-sdk/define';

import { PROPOSAL } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(PROPOSAL, 'proposal.listing', [PROPOSAL.field.listing]));
