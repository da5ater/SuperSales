import { defineLogicFunction } from 'twenty-sdk/define';

import { groups } from 'src/command-center/modules/groups.module';
import { runGroupReply } from 'src/groups/agent-run';
import { LOGIC_FUNCTION_B15 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { trackedFunction } from 'src/running/track';

// Every five minutes (at minute 4, off group-sort's 2): the group reply agent in shadow mode. It decides what it
// WOULD send to the oldest request post it has not decided, and logs it on the post; nothing is sent to Facebook.
// `now` (ISO) stands in for the clock and `limit` for the would-sends allowed this run (default 1), for the verify
// steps.
const handler = async (payload?: { now?: string; limit?: number }) => {
  const summary = await runGroupReply(createApi(), {
    now: payload?.now ? new Date(payload.now) : new Date(),
    ...(typeof payload?.limit === 'number' && payload.limit > 0 ? { limit: payload.limit } : {}),
  });
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(groups, 'groupReply', handler),
  name: 'group-reply',
  description: 'Every 5 minutes: the group reply agent decides what it would send to a request post (shadow mode, nothing is sent)',
  timeoutSeconds: 60,
  cronTriggerSettings: { pattern: '4-59/5 * * * *' },
});
