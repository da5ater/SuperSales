import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { inbox } from 'src/marketing/inbox';
import type { InboxRequest } from 'src/marketing/inbox-contract';
import { readViewerAccess, userWorkspaceIdOfToken } from 'src/roles/viewer';

const handler = async (event: RoutePayload<InboxRequest>) => {
  const api = createApi();
  return inbox(api, await readViewerAccess(api), userWorkspaceIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN), event.body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.marketingEnquiries,
  name: 'marketing-enquiries',
  description: 'Follow simulated Page comments through handoff and viewing attendance',
  timeoutSeconds: 180,
  handler,
  httpRouteTriggerSettings: { path: '/marketing-enquiries', httpMethod: 'POST', isAuthRequired: true },
});
