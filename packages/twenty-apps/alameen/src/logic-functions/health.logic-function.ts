import { defineLogicFunction } from 'twenty-sdk/define';

import { MODULES } from 'src/command-center/registry';
import { readHealth } from 'src/health/io';
import { JOB_RUN, LOGIC_FUNCTION_B17, OPS_SWITCH } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

// POST /s/health: صحة الأقسام's cards, `{ now, modules }`: each module's health jobs with their last run, and its
// kill switches. `now` lets the widget correct its clock. Empty for a caller whose role may not read jobRun and
// opsSwitch.
const handler = async () => {
  const now = new Date();
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), [JOB_RUN.object, OPS_SWITCH.object])) return { now: now.toISOString(), modules: [] };
  return { now: now.toISOString(), modules: await readHealth(api, MODULES, now) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B17.health,
  name: 'health',
  description: 'صحة الأقسام: whether each module ran lately, and its kill switches',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/health', httpMethod: 'POST', isAuthRequired: true },
});
