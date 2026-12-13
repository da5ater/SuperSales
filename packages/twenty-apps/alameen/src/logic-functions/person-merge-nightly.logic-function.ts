import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION_B64 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { failWhenNothingMerged, runPersonMerge } from 'src/jobs/person-merge-run';
import { type Run, tracked } from 'src/running/track';

const TIMEOUT_SECONDS = 300;

// Nightly: merges every set of live people sharing a phone (#64). It backfills after an install and catches what
// the five-minute run missed. `payload.now` (an ISO time) stands in for the clock, for the verify steps.
const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runPersonMerge(createApi(), { now, since: null, maxClusters: 200, budgetMs: TIMEOUT_SECONDS * 1000 * 0.8 }, run);
  console.log(JSON.stringify(summary));
  failWhenNothingMerged(summary);
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B64.personMergeNightly,
  name: 'person-merge-nightly',
  description: 'Nightly: merge every set of people sharing a phone number',
  timeoutSeconds: TIMEOUT_SECONDS,
  handler: tracked(crm, 'personMergeNightly', handler),
  // 03:07 worker local time, before the other nightly jobs (broker 03:17, 03:27, 03:30, match-nightly 03:47), so
  // they count the merged people once.
  cronTriggerSettings: { pattern: '7 3 * * *' },
});
