import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { MODULES } from 'src/command-center/registry';
import { JOB_RUN, LOGIC_FUNCTION_B17 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { userName } from 'src/pulse/io';
import { userIdOfToken } from 'src/pulse/new-listings';
import { mayRead, readViewerAccess } from 'src/roles/viewer';
import { requestStop, type StopAnswer } from 'src/running/io';

// POST /s/running/stop `{ id, runId }`: the signed-in user pressed أوقف on that run. The name written as who
// asked comes from the route's own access token, never the body.
const handler = async (event: RoutePayload<{ id?: unknown; runId?: unknown }>): Promise<StopAnswer> => {
  const { id, runId } = event.body ?? {};
  const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
  if (typeof id !== 'string' || typeof runId !== 'string' || !userId) return { ok: false, reason: 'الطلب مش مظبوط' };
  const api = createApi();
  // Whoever may see the lane may stop a run in it.
  if (!mayRead(await readViewerAccess(api), [JOB_RUN.object])) return { ok: false, reason: 'مش مسموحلك' };
  return requestStop(api, MODULES, { id, runId }, (await userName(api, userId)) || 'حد', new Date());
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B17.runningStop,
  name: 'running-stop',
  description: 'Asks one running job run to stop at its next check',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/running/stop', httpMethod: 'POST', isAuthRequired: true },
});
