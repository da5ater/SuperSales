import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runBrokers } from 'src/jobs/broker-run';
import { type Run, tracked } from 'src/running/track';

// Each run looks back three windows, so a run that was late or failed is covered by the next ones.
export const RECENT_MINUTES = 15;

// Every five minutes: recounts the posters of Sightings changed in the last RECENT_MINUTES. A cron job, not a
// database-event trigger, for the reason match-recent gives (+720 MB on the worker for a burst, B6a).
// `payload.now` (an ISO time) stands in for the clock, for the verify steps.
const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runBrokers(createApi(), { now, since: new Date(now.getTime() - RECENT_MINUTES * 60_000) }, run);
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.brokerRecent,
  name: 'broker-recent',
  description: 'Every 5 minutes: broker likelihood of the posters of sightings changed in the last 15 minutes',
  timeoutSeconds: 120,
  handler: tracked(crm, 'brokerRecent', handler),
  // One minute after match-recent's ticks, so the two seldom start together.
  cronTriggerSettings: { pattern: '1-59/5 * * * *' },
});
