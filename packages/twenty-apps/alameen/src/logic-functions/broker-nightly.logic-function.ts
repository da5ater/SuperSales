import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runBrokers } from 'src/jobs/broker-run';
import { type Run, tracked } from 'src/running/track';

// Nightly: recounts every poster. It backfills after an install and repairs what the five-minute run cannot
// see: posts leaving the one-year window and a sighting moved to another poster. `payload.now` (an ISO time)
// stands in for the clock, for the verify steps.
const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runBrokers(createApi(), { now, since: null }, run);
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.brokerNightly,
  name: 'broker-nightly',
  description: 'Nightly: broker likelihood of every poster from their sightings of the last year',
  timeoutSeconds: 300,
  handler: tracked(crm, 'brokerNightly', handler),
  // 03:17 worker local time, away from the other nightly jobs (area roll-up 01:00, match-nightly 03:47).
  cronTriggerSettings: { pattern: '17 3 * * *' },
});
