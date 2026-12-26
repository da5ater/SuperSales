import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readFunnel } from 'src/jobs/buyer-observations';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async () => {
  const api = createApi();
  return readFunnel(api, await readViewerAccess(api), new Date());
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.funnelRates,
  name: 'funnel-rates',
  description: 'Buyer history and measured rates, with the current seller funnel',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/funnel-rates', httpMethod: 'POST', isAuthRequired: true },
});
