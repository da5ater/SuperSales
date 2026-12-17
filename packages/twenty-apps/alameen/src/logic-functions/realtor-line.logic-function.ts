import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { emit } from 'src/command-center/emit';
import { LOGIC_FUNCTION_B18 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { answerInbound, type LineResult } from 'src/realtor-line/line';
import { verifySignature } from 'src/realtor-line/whatsapp';

// POST /s/realtor-line: WhatsApp's webhook for the realtor line (B18, #90). Meta cannot send a Twenty token, so
// the route is public and Meta's signature over the raw bytes is the gate: a body that fails it is never parsed,
// read or answered. Runs with the app role (there is no caller).
const handler = async (event: RoutePayload<unknown>): Promise<LineResult> => {
  if (!verifySignature(event.rawBody, event.headers['x-hub-signature-256'], process.env.WA_APP_SECRET)) {
    return { ok: false, answered: 0, skipped: 0 };
  }
  const api = createApi();
  return answerInbound({ api, record: (row) => emit(api, [row]), fetch, env: process.env, now: new Date() }, event.rawBody!);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B18.realtorLine,
  name: 'realtor-line',
  description: 'Answers our realtors on the WhatsApp realtor line, read-only, one event per answer',
  timeoutSeconds: 60,
  handler,
  httpRouteTriggerSettings: { path: '/realtor-line', httpMethod: 'POST', isAuthRequired: false, forwardedRequestHeaders: ['x-hub-signature-256'] },
});
