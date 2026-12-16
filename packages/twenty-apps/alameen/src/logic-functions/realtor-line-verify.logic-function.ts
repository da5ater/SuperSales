import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION_B18 } from 'src/ids';
import { challengeAnswer } from 'src/realtor-line/whatsapp';

// GET /s/realtor-line: Meta's subscribe handshake for the webhook. Answers the challenge only for WA_VERIFY_TOKEN;
// reads and writes nothing.
const handler = async (event: RoutePayload<unknown>): Promise<string> => challengeAnswer(event.queryStringParameters, process.env.WA_VERIFY_TOKEN);

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B18.realtorLineVerify,
  name: 'realtor-line-verify',
  description: "Answers Meta's webhook challenge for the realtor line",
  timeoutSeconds: 10,
  handler,
  httpRouteTriggerSettings: { path: '/realtor-line', httpMethod: 'GET', isAuthRequired: false },
});
