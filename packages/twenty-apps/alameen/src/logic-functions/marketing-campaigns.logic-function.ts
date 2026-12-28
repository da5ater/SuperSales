import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { campaigns } from 'src/marketing/campaigns';
import { type CampaignRequest } from 'src/marketing/contract';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<CampaignRequest>) => {
  const api = createApi();
  return campaigns(api, await readViewerAccess(api), event.body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.marketingCampaigns,
  name: 'marketing-campaigns',
  description: 'Plan and assign shoots for available listings on the shared board',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/marketing-campaigns', httpMethod: 'POST', isAuthRequired: true },
});
