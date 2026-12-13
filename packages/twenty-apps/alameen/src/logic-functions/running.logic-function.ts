import { defineLogicFunction } from 'twenty-sdk/define';

import { MODULES } from 'src/command-center/registry';
import { JOB_RUN, LOGIC_FUNCTION_B17 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { mayRead, readViewerAccess } from 'src/roles/viewer';
import { readRunning } from 'src/running/io';

// POST /s/running: شغال دلوقتي's cards, `{ now, runs }`: every running job run, and the failed or stopped ones of
// the last 10 minutes, each with its job's label, stop and heartbeat. `now` lets the widget correct its clock.
// Empty for a caller whose role may not read jobRun.
const handler = async () => {
  const now = new Date();
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), [JOB_RUN.object])) return { now: now.toISOString(), runs: [] };
  return { now: now.toISOString(), runs: await readRunning(api, MODULES, now) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B17.running,
  name: 'running',
  description: 'شغال دلوقتي: the background job runs going on now and the ones that failed or stopped lately',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/running', httpMethod: 'POST', isAuthRequired: true },
});
