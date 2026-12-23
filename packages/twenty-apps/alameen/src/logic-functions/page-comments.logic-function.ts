import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { receiveComments } from 'src/connections/page-comments';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { verifySignature } from 'src/realtor-line/whatsapp';

const handler = async ({ rawBody, headers }: RoutePayload<unknown>) => {
  if (!rawBody || !verifySignature(rawBody, headers['x-hub-signature-256'], process.env.FB_COMMENTS_APP_SECRET)) return { ok: false };
  try {
    return await receiveComments(createApi(), process.env, rawBody);
  } catch {
    throw new Error('Page comment receipt failed');
  }
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_CONNECTIONS.pageComments,
  name: 'page-comments',
  description: 'Receive public comments on the subscribed Facebook Page',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/page-comments', httpMethod: 'POST', isAuthRequired: false, forwardedRequestHeaders: ['x-hub-signature-256'] },
});
