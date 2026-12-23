import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { failWhenNothingMerged, runPersonMerge } from 'src/jobs/person-merge-run';
import { type Run, trackedFunction } from 'src/running/track';

// Each run looks back three windows, so a run that was late or failed is covered by the next ones.
export const RECENT_MINUTES = 15;
const TIMEOUT_SECONDS = 120;

const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runPersonMerge(createApi(), {
    now,
    since: new Date(now.getTime() - RECENT_MINUTES * 60_000),
    maxClusters: 20,
    budgetMs: TIMEOUT_SECONDS * 1000 * 0.8,
  }, run);
  console.log(JSON.stringify({ clusters: summary.clusters, swept: summary.swept, failed: summary.failed.length }));
  failWhenNothingMerged(summary);
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'personMergeRecent', handler),
  name: 'person-merge-recent',
  description: 'Check shared numbers and repair links to previously merged contacts',
  timeoutSeconds: TIMEOUT_SECONDS,
  // Three minutes after match-recent's ticks and two after broker-recent's.
  cronTriggerSettings: { pattern: '3-59/5 * * * *' },
});
