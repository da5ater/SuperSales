import { defineLogicFunction } from 'twenty-sdk/define';

import { groups } from 'src/command-center/modules/groups.module';
import { runGroupSort, SORT_LIMIT } from 'src/groups/sort-run';
import { createApi } from 'src/jobs/api';
import { trackedFunction } from 'src/running/track';

const TIMEOUT_SECONDS = 240;

// Every five minutes (at minute 2, off match-recent and broker-recent): the unsorted group posts, oldest first,
// at most `limit` (default 50). `now` (ISO) stands in for the clock, for the verify steps.
const handler = async (payload?: { now?: string; limit?: number }) => {
  const summary = await runGroupSort(createApi(), {
    now: payload?.now ? new Date(payload.now) : new Date(),
    limit: typeof payload?.limit === 'number' && payload.limit > 0 ? payload.limit : SORT_LIMIT,
    env: process.env,
    budgetMs: TIMEOUT_SECONDS * 1000 * 0.7,
  });
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(groups, 'groupSort', handler),
  name: 'group-sort',
  description: 'Every 5 minutes: sort new Facebook group posts; a request becomes a wish with a drafted reply on اليوم',
  timeoutSeconds: TIMEOUT_SECONDS,
  cronTriggerSettings: { pattern: '2-59/5 * * * *' },
});
