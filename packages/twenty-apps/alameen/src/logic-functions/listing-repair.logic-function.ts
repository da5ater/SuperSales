import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { questionReview } from 'src/vivia/question-review';
import { readViewerAccess, userWorkspaceIdOfToken } from 'src/roles/viewer';
import { repairListing, type RepairRequest } from 'src/vivia/repair';

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.listingRepair'),
  name: 'listing-repair',
  description: 'Review one listing and repair missing floor or rooms on its linked property',
  timeoutSeconds: 30,
  handler: async (event: RoutePayload<RepairRequest>) => {
    const api = createApi();
    const viewer = await readViewerAccess(api);
    if (event.body?.action === 'questions') {
      const { currentUser } = await api.metadata<{ currentUser: { firstName: string; lastName: string } }>('{ currentUser { firstName lastName } }');
      return questionReview(api, viewer, userWorkspaceIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN), event.body.listingId, event.body.value, () => new Date(), [currentUser.firstName, currentUser.lastName].join(' ').trim());
    }
    return repairListing(api, viewer, event.body ?? {}, new Date(), userWorkspaceIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN));
  },
  httpRouteTriggerSettings: { path: '/listing-repair', httpMethod: 'POST', isAuthRequired: true },
});
