import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type BriefRequest } from 'src/marketing/brief/draft';
import { shootBrief } from 'src/marketing/brief/store';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<BriefRequest>) => {
  const api = createApi();
  return shootBrief(api, await readViewerAccess(api), event.body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.shootBrief,
  name: 'shoot-brief',
  description: 'Read or save a private shoot brief against current listing facts',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/shoot-brief', httpMethod: 'POST', isAuthRequired: true },
});
