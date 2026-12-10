import { defineIndex } from 'twenty-sdk/define';

import { DEAL } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(DEAL, 'deal.commissionCollection', [DEAL.field.commissionCollection]));
