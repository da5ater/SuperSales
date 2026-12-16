import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { MODULES } from 'src/command-center/registry';
import { setSwitch } from 'src/health/io';
import { JOB_RUN, LOGIC_FUNCTION_B17, OPS_SWITCH } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { userName } from 'src/pulse/io';
import { userIdOfToken } from 'src/pulse/new-listings';
import { mayRead, readViewerAccess } from 'src/roles/viewer';
import { type StopAnswer } from 'src/running/io';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = { module?: unknown; key?: unknown; off?: unknown; version?: unknown };

// POST /s/switches/set `{ module, key, off, version }`: the signed-in user flipped a kill switch on صحة الأقسام,
// having seen it at `version` (null for one never flipped). Who flipped it comes from the route's own access
// token, never the body. Whoever may see the lane may flip, as whoever may see it may stop a run.
const handler = async (event: RoutePayload<Body>): Promise<StopAnswer> => {
  const { module, key, off, version } = event.body ?? {};
  const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
  const versionOk = version === null || version === '' || (typeof version === 'string' && UUID.test(version));
  if (typeof module !== 'string' || typeof key !== 'string' || typeof off !== 'boolean' || !versionOk || !userId) return { ok: false, reason: 'الطلب مش مظبوط' };
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), [JOB_RUN.object, OPS_SWITCH.object])) return { ok: false, reason: 'مش مسموحلك' };
  return setSwitch(api, MODULES, { module, key, off, version: version || null }, (await userName(api, userId)) || 'حد', new Date());
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B17.switchSet,
  name: 'switch-set',
  description: 'Turns one kill switch off or back on',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/switches/set', httpMethod: 'POST', isAuthRequired: true },
});
