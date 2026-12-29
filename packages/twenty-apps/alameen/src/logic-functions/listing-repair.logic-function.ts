import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { questionReview, reviewerName, type Reviewer } from 'src/vivia/question-review';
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
      const actor = userWorkspaceIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
      const { currentUser } = await api.metadata<{ currentUser: Reviewer }>(`{
        currentUser { firstName lastName workspaceMember { userWorkspaceId name { firstName lastName } } }
      }`);
      return questionReview(api, viewer, actor, event.body.listingId, event.body.value, () => new Date(), reviewerName(currentUser, actor));
    }
    return repairListing(api, viewer, event.body ?? {}, new Date(), userWorkspaceIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN));
  },
  httpRouteTriggerSettings: { path: '/listing-repair', httpMethod: 'POST', isAuthRequired: true },
});
