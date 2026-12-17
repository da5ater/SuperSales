import { defineLogicFunction } from 'twenty-sdk/define';

import { aiConnection, aiSettings, metaConnection, viviaConnection } from 'src/connections/connections';
import { checkAi, checkMeta, mayConnect } from 'src/connections/io';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';

// POST /s/connections: الاتصالات's cards, `{ now, canConnect, accounts }`. Each account is checked live against
// its provider (the AI only for a caller who may connect); the answer carries states and Meta's or the
// provider's own words, never a token or key. Anyone signed in sees the states; `canConnect` (the APPLICATIONS
// permission) says whether they get the Connect buttons.
const handler = async () => {
  const now = new Date();
  const api = createApi();
  const settings = aiSettings(process.env);
  const [canConnect, meta] = await Promise.all([mayConnect(api), checkMeta(process.env)]);
  // Each AI check is a paid call: only the person who may connect spends one; the others see that a key is set.
  const ai = !settings ? { kind: 'missing' as const } : canConnect ? await checkAi(settings) : { kind: 'unchecked' as const };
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
