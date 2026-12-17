import { defineLogicFunction } from 'twenty-sdk/define';

import { emit } from 'src/command-center/emit';
import { realtor } from 'src/command-center/modules/realtor.module';
import { createApi } from 'src/jobs/api';
import { sendNudges } from 'src/realtor-line/nudge-run';
import { trackedFunction } from 'src/running/track';

// Every 15 minutes: a realtor of ours who went quiet in the middle of adding a flat on the realtor line gets its open
// question again (B18 slice 5, #90). `payload.now` is the verify steps' clock.
const handler = async (payload?: { now?: string }) => {
  const started = Date.now();
  const api = createApi();
  const now = payload?.now ? new Date(payload.now) : new Date(started);
  const summary = await sendNudges({ api, record: (row) => emit(api, [row]), fetch, env: process.env, now });
  const result = { ...summary, apiCalls: api.calls(), ms: Date.now() - started };
  console.log(JSON.stringify(result));
  return result;
};

export default defineLogicFunction({
  ...trackedFunction(realtor, 'nudge', handler),
  name: 'realtor-line-nudge',
  description: 'Every 15 minutes: send the open question again to a realtor who went quiet mid-draft on the realtor line',
  timeoutSeconds: 60,
  // Every 15 minutes in worker local time; quiet hours are read in Cairo time inside (src/realtor-line/nudge.ts).
  cronTriggerSettings: { pattern: '*/15 * * * *' },
});
