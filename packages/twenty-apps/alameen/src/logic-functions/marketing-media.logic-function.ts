import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type MediaRequest } from 'src/marketing/media-contract';
import { mediaRevisions } from 'src/marketing/media-revisions';
import { readViewerAccess } from 'src/roles/viewer';

const handler = async (event: RoutePayload<MediaRequest>) => {
  const api = createApi();
  return mediaRevisions(api, await readViewerAccess(api), event.body);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.marketingMedia,
  name: 'marketing-media',
  description: 'Edit private campaign footage and preview only the exact approved export',
  timeoutSeconds: 180,
  handler,
  httpRouteTriggerSettings: { path: '/marketing-media', httpMethod: 'POST', isAuthRequired: true },
});
