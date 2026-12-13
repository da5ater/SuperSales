import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { vivia } from 'src/command-center/modules/vivia.module';
import { LOGIC_FUNCTION_B9 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runReadiness } from 'src/jobs/readiness-run';
import { tracked } from 'src/running/track';

// Readiness of a listing whose own inputs changed, and nightly of every listing: the night run is what marks
// a listing unconfirmed when its 30 days pass with no event, and repairs any missed one.
const handler = async (payload: Partial<DatabaseEventPayload>) => {
  const started = Date.now();
  const api = createApi();
  const result = await runReadiness(api, payload.recordId ? [payload.recordId] : 'all', new Date(started));
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B9.listingReadiness,
  name: 'listing-readiness',
  description: 'Recompute a listing\'s Vivia readiness when its price, property or confirmation changes, and every listing nightly',
  timeoutSeconds: 120,
  handler: tracked(vivia, 'listingReadiness', handler, { only: (payload) => !payload.recordId }),
  databaseEventTriggerSettings: reactionSettings(vivia.reactions.listingReadiness),
  // 06:10 worker local time, after listing-freshness.
  cronTriggerSettings: { pattern: '10 6 * * *' },
});
