import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { type FamilyRequest } from 'src/family-intake/contract';
import { receive, type ReceiveRequest } from 'src/family-intake/receive';
import { familyIntake } from 'src/family-intake/review';
import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess } from 'src/roles/viewer';

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.familyIntake'),
  name: 'family-intake',
  description: 'Review private family evidence and record test questions without sending messages',
  timeoutSeconds: 30,
  handler: async (event: RoutePayload<FamilyRequest | ReceiveRequest>) => {
    const api = createApi();
    const [viewer, user] = await Promise.all([
      readViewerAccess(api),
      api.metadata<{ currentUser: { workspaceMember: { locale: string } | null } }>('{ currentUser { workspaceMember { locale } } }').catch(() => null),
    ]);
    if (event.body?.action === 'receive') return receive(api, viewer, event.body);
    const locale = user?.currentUser.workspaceMember?.locale?.startsWith('en') ? 'en' : 'ar';
    return familyIntake(api, viewer, event.body, locale);
  },
  httpRouteTriggerSettings: { path: '/family-intake', httpMethod: 'POST', isAuthRequired: true },
});
