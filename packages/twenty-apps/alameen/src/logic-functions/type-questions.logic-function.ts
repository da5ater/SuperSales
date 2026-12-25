import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess, userWorkspaceIdOfToken } from 'src/roles/viewer';
import { type QuestionRequest, typeQuestions } from 'src/vivia/type-questions';

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.typeQuestions'),
  name: 'type-questions',
  description: 'Review repeated objections and record private property answers',
  timeoutSeconds: 30,
  handler: async (event: RoutePayload<QuestionRequest>) => {
    const api = createApi();
    const viewer = await readViewerAccess(api);
    return typeQuestions(api, viewer, userWorkspaceIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN), event.body ?? {}, new Date());
  },
  httpRouteTriggerSettings: { path: '/type-questions', httpMethod: 'POST', isAuthRequired: true },
});
