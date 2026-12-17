import { defineLogicFunction } from 'twenty-sdk/define';

import { aiConnection, aiSettings, metaConnection, viviaConnection } from 'src/connections/connections';
import { checkAi, checkMeta, mayConnect } from 'src/connections/io';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';

// POST /s/connections: الاتصالات's cards, `{ now, canConnect, accounts }`. Each account is checked live against
// its provider; the answer carries states and Meta's or the provider's own words, never a token or key. Anyone
// signed in sees the states; `canConnect` (the APPLICATIONS permission) says whether they get the Connect buttons.
const handler = async () => {
  const now = new Date();
  const api = createApi();
  const [canConnect, meta, ai] = await Promise.all([mayConnect(api), checkMeta(process.env), checkAi(aiSettings(process.env))]);
  return { now: now.toISOString(), canConnect, accounts: [metaConnection(meta, now), viviaConnection(), aiConnection(ai)] };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_CONNECTIONS.status,
  name: 'connections',
  description: 'الاتصالات: whether each outside account (Meta, Vivia, the AI model) is connected',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/connections', httpMethod: 'POST', isAuthRequired: true },
});
