import { defineIndex } from 'twenty-sdk/define';

import { OPS_EVENT } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(OPS_EVENT, 'opsEvent.occurredAt', [OPS_EVENT.field.occurredAt]));
