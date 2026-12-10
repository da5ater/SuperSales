import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordCreateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { personCreated, type PersonRecord } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordCreateEvent<PersonRecord>>) => ({
  emitted: await emit(createApi(), personCreated(event)),
});

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmPersonCreated,
  name: 'crm-person-created',
  description: 'Event crm.person.created for each new person',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['person.created']),
});
