import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { mayConnect } from 'src/connections/io';
import { pageFeed, type PageFeed } from 'src/connections/page-feed';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: RoutePayload<Record<string, unknown>>): Promise<PageFeed> => {
  if (!(await mayConnect(createApi()))) return { state: 'reconnect', detail: 'التوصيل لصاحب الحساب بس' };
  const { action, pageId, appId } = event.body ?? {};
  return pageFeed(process.env, action === 'subscribe' ? { pageId, appId } : undefined);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_CONNECTIONS.pageFeed,
  name: 'connections-page-feed',
  description: 'Checks Facebook Page access and subscribes the selected Page to feed changes on request',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/connections/page-feed', httpMethod: 'POST', isAuthRequired: true },
});
