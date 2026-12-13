import { defineLogicFunction } from 'twenty-sdk/define';

import { MODULES } from 'src/command-center/registry';
import { LOGIC_FUNCTION_B17 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readRunning } from 'src/running/io';

// POST /s/running: شغال دلوقتي's cards, `{ now, runs }`: every running job run, and the failed or stopped ones of
// the last 10 minutes, each with its job's label, stop and heartbeat. `now` lets the widget correct its clock.
const handler = async () => {
  const now = new Date();
  return { now: now.toISOString(), runs: await readRunning(createApi(), MODULES, now) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B17.running,
  name: 'running',
  description: 'شغال دلوقتي: the background job runs going on now and the ones that failed or stopped lately',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/running', httpMethod: 'POST', isAuthRequired: true },
});
