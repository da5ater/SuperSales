import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type ReleaseRequest } from 'src/marketing/release-contract';
import { releases } from 'src/marketing/releases';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<ReleaseRequest>) => {
  const api = createApi();
  return releases(api, await readViewerAccess(api), event.body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.marketingReleases,
  name: 'marketing-releases',
  description: 'Plan and approve one destination at a time without publishing',
  timeoutSeconds: 180,
  handler,
  httpRouteTriggerSettings: { path: '/marketing-releases', httpMethod: 'POST', isAuthRequired: true },
});
