import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { leadStageChanged, type PersonRecord, saleChanged } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<PersonRecord>>) => {
  const api = createApi();
  const { before, after } = event.properties;
  const rows = leadStageChanged(event);
  if (before.sellFirstLeadId === after.sellFirstLeadId && before.moneyReadiness === after.moneyReadiness) {
    return { emitted: await emit(api, rows) };
  }
  const ids = [...new Set([before.sellFirstLeadId, after.sellFirstLeadId].filter((id): id is string => !!id))];
  const sellers = await api.readWhereIn<{ id: string; name: PersonRecord['name'] }>('people', 'id name { firstName lastName }', 'id', ids)
    .catch(() => {
      console.warn('Seller names unavailable, recording the sale change with record IDs');
      return [];
    });
  return { emitted: await emit(api, [...rows, ...saleChanged(event, sellers)]) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmLeadStageChanged,
  name: 'crm-lead-stage-changed',
  description: 'Record lead stage and linked sale changes before timeline edits are grouped',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['lead.stage_changed']),
});
