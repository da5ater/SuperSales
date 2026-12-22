import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readSources } from 'src/pricing/read';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<{ listingId?: unknown }>) => {
  const api = createApi();
  return { sources: await readSources(api, await readViewerAccess(api), event.body?.listingId) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.priceSources,
  name: 'price-sources',
  description: 'Price records linked to a listing and its property, subject to the caller’s role',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/price-sources', httpMethod: 'POST', isAuthRequired: true },
});
