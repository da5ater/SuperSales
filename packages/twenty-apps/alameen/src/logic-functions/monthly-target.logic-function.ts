import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import type { ReleaseChange } from 'src/jobs/accepted-release';
import { createApi } from 'src/jobs/api';
import { monthlyOverview } from 'src/jobs/monthly-overview';
import type { CollectionChange } from 'src/jobs/save-collection-date';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event?: RoutePayload<CollectionChange | ReleaseChange>) => {
  const api = createApi();
  return monthlyOverview(api, await readViewerAccess(api), new Date(), event?.body ?? undefined);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.monthlyTarget,
  name: 'monthly-target',
  description: 'The الهدف الشهري widget on الفلوس and حصة النهارده on اليوم: this month against the commission target, and the deals and calls it takes',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/monthly-target', httpMethod: 'POST', isAuthRequired: true },
});
