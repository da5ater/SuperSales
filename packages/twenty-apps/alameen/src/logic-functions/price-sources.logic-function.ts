import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readComparisons } from 'src/pricing/comparisons';
import { readReference } from 'src/pricing/reference';
import { readSources } from 'src/pricing/read';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<{ listingId?: unknown; compare?: boolean }>) => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  const sources = await readSources(api, viewer, event.body?.listingId);
  if (sources && event.body?.compare === true) {
    const [comparisons, reference] = await Promise.all([readComparisons(api, viewer, sources), readReference(api, viewer, sources)]);
    return { sources, comparisons, reference };
  }
  return { sources };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.priceSources,
  name: 'price-sources',
  description: 'Price records linked to a listing and its property, subject to the caller’s role',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/price-sources', httpMethod: 'POST', isAuthRequired: true },
});
