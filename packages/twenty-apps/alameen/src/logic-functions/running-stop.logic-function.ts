import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { MODULES } from 'src/command-center/registry';
import { LOGIC_FUNCTION_B17 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { userName } from 'src/pulse/io';
import { userIdOfToken } from 'src/pulse/new-listings';
import { requestStop, type StopAnswer } from 'src/running/io';

// POST /s/running/stop `{ id, startedAt }`: the signed-in user pressed أوقف on that run. The name written as who
// asked comes from the route's own access token, never the body.
const handler = async (event: RoutePayload<{ id?: unknown; startedAt?: unknown }>): Promise<StopAnswer> => {
  const { id, startedAt } = event.body ?? {};
  const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
  if (typeof id !== 'string' || typeof startedAt !== 'string' || !userId) return { ok: false, reason: 'الطلب مش مظبوط' };
  const api = createApi();
  return requestStop(api, MODULES, { id, startedAt }, (await userName(api, userId)) || 'حد', new Date());
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B17.runningStop,
  name: 'running-stop',
  description: 'Asks one running job run to stop at its next check',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/running/stop', httpMethod: 'POST', isAuthRequired: true },
});
