import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { failWhenNothingMerged, runPersonMerge } from 'src/jobs/person-merge-run';
import { type Run, trackedFunction } from 'src/running/track';

const TIMEOUT_SECONDS = 300;

const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runPersonMerge(createApi(), { now, since: null, maxClusters: 200, budgetMs: TIMEOUT_SECONDS * 1000 * 0.8 }, run);
  console.log(JSON.stringify({ clusters: summary.clusters, swept: summary.swept, failed: summary.failed.length }));
  failWhenNothingMerged(summary);
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'personMergeNightly', handler),
  name: 'person-merge-nightly',
  description: 'Check shared numbers and repair links to previously merged contacts',
  timeoutSeconds: TIMEOUT_SECONDS,
  // 03:07 worker local time, before the other nightly jobs (broker 03:17, 03:27, 03:30, match-nightly 03:47), so
  // they count the merged people once.
  cronTriggerSettings: { pattern: '7 3 * * *' },
});
