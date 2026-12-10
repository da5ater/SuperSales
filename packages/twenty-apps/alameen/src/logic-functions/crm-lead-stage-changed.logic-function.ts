import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { leadStageChanged, type PersonRecord } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<PersonRecord>>) => ({
  emitted: await emit(createApi(), leadStageChanged(event)),
});

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmLeadStageChanged,
  name: 'crm-lead-stage-changed',
  description: 'Event crm.lead.stage_changed when the buyer or seller stage of a person moves',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['lead.stage_changed']),
});
