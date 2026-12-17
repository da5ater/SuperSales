import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { aiConnection, type Connection, readAiForm } from 'src/connections/connections';
import { checkAi, mayConnect, saveAiSettings } from 'src/connections/io';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';

export const NOT_ALLOWED = 'التوصيل لصاحب الحساب بس';

type Answer = { ok: true; account: Connection } | { ok: false; reason: string };

// POST /s/connections/ai `{ baseUrl, apiKey, model }`: the AI card's Connect. The key is tried first (one chat
// completion of one token) and saved only when the provider answers, so a typo never replaces a working key. The
// answer is the card's new state from that try: Twenty serves the old variables for a few seconds after a save,
// so a fresh /s/connections right away could still show the old key.
const handler = async (event: RoutePayload<Record<string, unknown>>): Promise<Answer> => {
  const api = createApi();
  if (!(await mayConnect(api))) return { ok: false, reason: NOT_ALLOWED };
  const form = readAiForm(event.body);
  if ('reason' in form) return { ok: false, reason: form.reason };
  const account = aiConnection(await checkAi(form.settings));
  if (account.state !== 'connected') return { ok: false, reason: account.detail ?? 'المفتاح مشتغلش' };
  const applicationId = process.env.APPLICATION_ID;
  if (!applicationId) return { ok: false, reason: 'مش لاقي التطبيق' };
  await saveAiSettings(api, applicationId, form.settings);
  return { ok: true, account };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_CONNECTIONS.aiConnect,
  name: 'connections-ai',
  description: 'Connects the AI model: tries the pasted key, then saves it',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/connections/ai', httpMethod: 'POST', isAuthRequired: true },
});
