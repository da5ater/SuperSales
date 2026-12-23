import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { challengeAnswer } from 'src/realtor-line/whatsapp';

const handler = async (event: RoutePayload<unknown>) =>
  challengeAnswer(event.queryStringParameters, process.env.FB_COMMENTS_VERIFY_TOKEN);

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_CONNECTIONS.pageCommentsVerify,
  name: 'page-comments-verify',
  description: 'Verify the Facebook Page comment callback',
  timeoutSeconds: 10,
  handler,
  httpRouteTriggerSettings: { path: '/page-comments', httpMethod: 'GET', isAuthRequired: false },
});
