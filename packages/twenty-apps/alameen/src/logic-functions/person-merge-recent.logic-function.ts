import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION_B64 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { failWhenNothingMerged, runPersonMerge } from 'src/jobs/person-merge-run';
import { type Run, tracked } from 'src/running/track';

// Each run looks back three windows, so a run that was late or failed is covered by the next ones.
export const RECENT_MINUTES = 15;
const TIMEOUT_SECONDS = 120;

// Every five minutes: merges people changed in the last RECENT_MINUTES with whoever shares a phone with them
// (#64). A cron job, not a database-event trigger: a person made with New is saved empty first, and a trigger per
// row costs the worker a node process each (match-recent, B6a). `payload.now` (an ISO time) stands in for the
// clock, for the verify steps.
const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runPersonMerge(createApi(), {
    now,
    since: new Date(now.getTime() - RECENT_MINUTES * 60_000),
    maxClusters: 20,
    budgetMs: TIMEOUT_SECONDS * 1000 * 0.8,
  }, run);
  console.log(JSON.stringify(summary));
  failWhenNothingMerged(summary);
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B64.personMergeRecent,
  name: 'person-merge-recent',
  description: 'Every 5 minutes: merge people changed in the last 15 minutes with anyone sharing their phone',
  timeoutSeconds: TIMEOUT_SECONDS,
  handler: tracked(crm, 'personMergeRecent', handler),
  // Three minutes after match-recent's ticks and two after broker-recent's.
  cronTriggerSettings: { pattern: '3-59/5 * * * *' },
});
