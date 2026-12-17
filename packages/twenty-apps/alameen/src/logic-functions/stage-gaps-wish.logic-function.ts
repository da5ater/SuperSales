import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { runStageGaps } from 'src/jobs/stage-gaps-run';
import { trackedFunction } from 'src/running/track';

type Wish = { buyerId?: string | null };

// A wish is one of what a buyer's stage needs: the buyer it was on and is on now, so moving a wish to another
// buyer fixes both. Created, deleted, restored and destroyed wishes pass the field filter too.
const handler = async (payload: DatabaseEventPayload) => {
  const started = Date.now();
  const { before, after } = payload.properties as { before?: Wish; after?: Wish };
  const buyerIds = [...new Set([before?.buyerId, after?.buyerId].filter((id): id is string => Boolean(id)))];
  const api = createApi();
  const result = await runStageGaps(api, buyerIds);
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'stageGapsWish', handler),
  name: 'stage-gaps-wish',
  description: 'Recompute what the buyers of a wish still need when the wish is added, moved or removed',
  timeoutSeconds: 60,
  databaseEventTriggerSettings: reactionSettings(crm.reactions.stageGapsWish),
});
