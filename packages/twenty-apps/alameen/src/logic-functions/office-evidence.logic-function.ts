import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { crm } from 'src/command-center/modules/crm.module';
import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { officeEvidence, type OfficeRequest } from 'src/jobs/office-evidence';
import { runOffices } from 'src/jobs/office-run';
import { readViewerAccess } from 'src/roles/viewer';
import { JobRunConflict, trackedFunction } from 'src/running/track';

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.officeEvidence'),
  name: 'office-evidence',
  description: 'Explain an office count and let an authorized operator repeat the nightly calculation',
  timeoutSeconds: 300,
  handler: async (event: RoutePayload<OfficeRequest>) => {
    const api = createApi();
    const viewer = await readViewerAccess(api);
    try {
      return await officeEvidence(api, viewer, event.body ?? {}, (retryAfter) =>
        trackedFunction(crm, 'officeNightly', () => runOffices(api, { now: new Date() }), { retryAfter }).handler({}));
    } catch (error) {
      if (error instanceof JobRunConflict) return { status: 'conflict' };
      throw error;
    }
  },
  httpRouteTriggerSettings: { path: '/office-evidence', httpMethod: 'POST', isAuthRequired: true },
});
