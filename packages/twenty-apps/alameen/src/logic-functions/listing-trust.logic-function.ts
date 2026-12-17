import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { trackedFunction } from 'src/running/track';
import { runTrust } from 'src/trust/run';

// The موثّق badge of a listing whose own parts changed (#114). Run with no recordId (executeOneLogicFunction) it
// recomputes every listing: the backfill after install, and the repair after its switch was off.
const handler = async (payload: Partial<DatabaseEventPayload>) => {
  const started = Date.now();
  const api = createApi();
  const result = await runTrust(api, payload.recordId ? { listings: [payload.recordId] } : 'all', new Date(started));
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'listingTrust', handler),
  name: 'listing-trust',
  description: 'Recompute a listing\'s موثّق badge end date when its visit, confirmation, status or deal type changes, or every listing\'s when run by hand',
  // A run over every listing makes one update per distinct end date (most listings have their own confirmation
  // time), so a few thousand listings take a few thousand requests.
  timeoutSeconds: 300,
  databaseEventTriggerSettings: reactionSettings(crm.reactions.listingTrust),
});
