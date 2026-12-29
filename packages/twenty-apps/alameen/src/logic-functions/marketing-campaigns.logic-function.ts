import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { campaigns } from 'src/marketing/campaigns';
import { type CampaignRequest } from 'src/marketing/contract';
import type { ShootRequest } from 'src/marketing/shoot-contract';
import { shoots } from 'src/marketing/shoots';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<CampaignRequest | ShootRequest>) => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  const body = event.body;
  if (!body || body.action === 'list' || body.action === 'create' || body.action === 'update') return campaigns(api, viewer, body);
  if (!['suggest', 'accept', 'dismiss', 'retire', 'replay', 'record'].includes(body.action)) return { ok: false, reason: 'invalid' } as const;
  return shoots(api, viewer, body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.marketingCampaigns,
  name: 'marketing-campaigns',
  description: 'Plan and assign shoots for available listings on the shared board',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/marketing-campaigns', httpMethod: 'POST', isAuthRequired: true },
});
