import { defineIndex } from 'twenty-sdk/define';

import { OPS_EVENT } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(OPS_EVENT, 'opsEvent.typeOccurredAt', [OPS_EVENT.field.eventType, OPS_EVENT.field.occurredAt]));
