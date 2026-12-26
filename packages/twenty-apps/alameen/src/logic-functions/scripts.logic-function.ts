import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess } from 'src/roles/viewer';
import { manageScripts } from 'src/scripts/approved';
import { type Action } from 'src/scripts/draft';

const handler = async (event: RoutePayload<Action>) => {
  const api = createApi();
  return manageScripts(api, await readViewerAccess(api), event.body ?? undefined);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.scripts,
  name: 'scripts',
  description: 'Review selected fields, approve a call script and pause suggestions',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/scripts', httpMethod: 'POST', isAuthRequired: true },
});
