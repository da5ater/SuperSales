import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type ReleaseRequest } from 'src/marketing/release-contract';
import { releases } from 'src/marketing/releases';
import { results } from 'src/marketing/results';
import type { ResultsRequest } from 'src/marketing/results-contract';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<ReleaseRequest | ResultsRequest>) => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (event.body?.action === 'results' || event.body?.action === 'metrics') return results(api, viewer, event.body);
  return releases(api, viewer, event.body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.marketingReleases,
  name: 'marketing-releases',
  description: 'Plan and approve one destination at a time without publishing',
  timeoutSeconds: 180,
  handler,
  httpRouteTriggerSettings: { path: '/marketing-releases', httpMethod: 'POST', isAuthRequired: true },
});
