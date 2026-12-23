import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess } from 'src/roles/viewer';
import { repairListing, type RepairRequest } from 'src/vivia/repair';

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.listingRepair'),
  name: 'listing-repair',
  description: 'Review one listing and repair missing floor or rooms on its linked property',
  timeoutSeconds: 30,
  handler: async (event: RoutePayload<RepairRequest>) => {
    const api = createApi();
    return repairListing(api, await readViewerAccess(api), event.body ?? {}, new Date());
  },
  httpRouteTriggerSettings: { path: '/listing-repair', httpMethod: 'POST', isAuthRequired: true },
});
