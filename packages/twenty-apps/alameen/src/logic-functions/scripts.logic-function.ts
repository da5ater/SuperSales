import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess } from 'src/roles/viewer';
import { manageScripts } from 'src/scripts/approved';
import { type StudyAction } from 'src/scripts/comparison';
import { type Action } from 'src/scripts/draft';
import { study } from 'src/scripts/study';

const handler = async (event: RoutePayload<Action | StudyAction>) => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  return event.body?.action === 'study' ? study(api, viewer, event.body) : manageScripts(api, viewer, event.body ?? undefined);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.scripts,
  name: 'scripts',
  description: 'Review selected fields, approve a call script and pause suggestions',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/scripts', httpMethod: 'POST', isAuthRequired: true },
});
