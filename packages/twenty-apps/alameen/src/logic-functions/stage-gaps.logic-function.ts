import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { runStageGaps } from 'src/jobs/stage-gaps-run';
import { trackedFunction } from 'src/running/track';

// What a person's stage still needs, for one person whose own facts changed, and nightly for everyone: the night
// run fills people who existed before this field and repairs any missed event. Writes only stageMissing, which
// no trigger listens to.
const handler = async (payload: Partial<DatabaseEventPayload>) => {
  const started = Date.now();
  const api = createApi();
  const result = await runStageGaps(api, payload.recordId ? [payload.recordId] : 'all');
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'stageGaps', handler, { only: (payload) => !payload.recordId }),
  name: 'stage-gaps',
  description: 'Recompute what a person\'s stage still needs when their facts change, and every person nightly',
  timeoutSeconds: 120,
  databaseEventTriggerSettings: reactionSettings(crm.reactions.stageGaps),
  // 06:25 worker local time.
  cronTriggerSettings: { pattern: '25 6 * * *' },
});
