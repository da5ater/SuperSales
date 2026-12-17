import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { trackedFunction } from 'src/running/track';
import { runTrust } from 'src/trust/run';

// The موثّق badge of every listing on a property whose papers were seen, or unseen (#114). A created, trashed,
// restored or destroyed property passes the field filter too; one with no listings reads nothing.
const handler = async (payload: DatabaseEventPayload) => {
  const started = Date.now();
  const api = createApi();
  const result = await runTrust(api, { properties: payload.recordId ? [payload.recordId] : [] }, new Date(started));
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'listingTrustProperty', handler),
  name: 'listing-trust-property',
  description: 'Recompute the موثّق badge end date of a property\'s listings when its papers-checked date changes',
  timeoutSeconds: 60,
  databaseEventTriggerSettings: reactionSettings(crm.reactions.listingTrustProperty),
});
