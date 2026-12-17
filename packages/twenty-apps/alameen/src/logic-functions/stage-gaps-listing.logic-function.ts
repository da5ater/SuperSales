import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { runStageGaps } from 'src/jobs/stage-gaps-run';
import { trackedFunction } from 'src/running/track';

type Listing = { ownerId?: string | null };

// A listing is one of what a seller's stage needs: the owner it was on and is on now. Created, deleted, restored
// and destroyed listings pass the field filter too.
const handler = async (payload: DatabaseEventPayload) => {
  const started = Date.now();
  const { before, after } = payload.properties as { before?: Listing; after?: Listing };
  const ownerIds = [...new Set([before?.ownerId, after?.ownerId].filter((id): id is string => Boolean(id)))];
  const api = createApi();
  const result = await runStageGaps(api, ownerIds);
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'stageGapsListing', handler),
  name: 'stage-gaps-listing',
  description: 'Recompute what the owners of a listing still need when the listing is added, moved or removed',
  timeoutSeconds: 60,
  databaseEventTriggerSettings: reactionSettings(crm.reactions.stageGapsListing),
});
