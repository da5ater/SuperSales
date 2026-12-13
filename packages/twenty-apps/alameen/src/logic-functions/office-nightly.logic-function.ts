import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runOffices } from 'src/jobs/office-run';
import { tracked } from 'src/running/track';

// Nightly: recounts every office's listingsSeen from the Sightings of its people. `payload.now` (an ISO time)
// stands in for the clock, for the verify steps.
const handler = async (payload?: { now?: string }) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runOffices(createApi(), { now });
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.officeNightly,
  name: 'office-nightly',
  description: 'Nightly: posts seen in the last year from the people of each office (listingsSeen)',
  timeoutSeconds: 300,
  handler: tracked(crm, 'officeNightly', handler),
  // 03:27 worker local time: after broker-nightly (03:17), before media-file (03:30) and match-nightly (03:47).
  cronTriggerSettings: { pattern: '27 3 * * *' },
});
