import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordCreateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { type ViewingRecord, viewingStatus } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordCreateEvent<ViewingRecord>>) => ({
  emitted: await emit(createApi(), viewingStatus(event)),
});

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmViewingCreated,
  name: 'crm-viewing-created',
  description: 'Record the dated viewing status for buyer follow-up',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['viewing.created']),
});
