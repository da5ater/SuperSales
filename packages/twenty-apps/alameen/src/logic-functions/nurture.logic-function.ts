import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { createApi } from 'src/jobs/api';
import { readNurture } from 'src/jobs/nurture-run';
import { trackedFunction } from 'src/running/track';

// Daily: marks owners and past clients with their last contact and the day they are due for the monthly
// home-value message, and clears anyone who left both groups. The list is the people view تواصل شهري; nothing
// is sent from here. `payload.now` is the verify steps' clock.
const handler = async (payload?: { now?: string }) => {
  const started = Date.now();
  const now = payload?.now ? new Date(payload.now) : new Date(started);
  const api = createApi();
  const { changes, read } = await readNurture(api, now);
  const written = await api.updateByValue('Person', 'People', changes, (value) => value);

  const summary = {
    read,
    written: { people: written },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(crm, 'nurture', handler),
  name: 'nurture',
  description: 'Daily: mark owners and past clients with no contact in NURTURE_DAYS for the monthly home-value message',
  timeoutSeconds: 120,
  // 06:45 worker local time, after lead-lifecycle: the list is ready in the morning.
  cronTriggerSettings: { pattern: '45 6 * * *' },
});
