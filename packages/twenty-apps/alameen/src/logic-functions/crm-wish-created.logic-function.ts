import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordCreateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { wishCreated, type WishRecord } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordCreateEvent<WishRecord>>) => ({
  emitted: await emit(createApi(), wishCreated(event)),
});

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmWishCreated,
  name: 'crm-wish-created',
  description: 'Event crm.wish.created for each new wish',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['wish.created']),
});
