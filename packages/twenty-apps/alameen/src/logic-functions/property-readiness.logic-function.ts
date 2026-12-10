import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { vivia } from 'src/command-center/modules/vivia.module';
import { LOGIC_FUNCTION_B9 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { listingsOfProperty, runReadiness } from 'src/jobs/readiness-run';

// Readiness of a property's listings when a fact on the checklist changes.
const handler = async (payload: DatabaseEventPayload) => {
  const started = Date.now();
  const api = createApi();
  const result = await runReadiness(api, await listingsOfProperty(api, payload.recordId), new Date(started));
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B9.propertyReadiness,
  name: 'property-readiness',
  description: 'Recompute the Vivia readiness of a property\'s listings when a checklist fact changes',
  timeoutSeconds: 60,
  handler,
  databaseEventTriggerSettings: reactionSettings(vivia.reactions.propertyReadiness),
});
