import { facebookAction, type FacebookResult, type FacebookSetup } from 'src/connections/facebook-consent';
import { reviewReply } from 'src/connections/page-reply';
import { type Review } from 'src/connections/page-answer';
import { sessionAction, trialOrigin, type Result } from 'src/connections/trial';
import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { mayConnect } from 'src/connections/io';
import { pageFeed, type PageFeed } from 'src/connections/page-feed';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: RoutePayload<Record<string, unknown>>): Promise<PageFeed | Result | Review | FacebookSetup | FacebookResult> => {
  if (!(await mayConnect(createApi()))) return { state: 'reconnect', detail: 'التوصيل لصاحب الحساب بس' };
  const { action, pageId, appId } = event.body ?? {};
  if (typeof action === 'string' && action.startsWith('facebook-')) {
    try { return await facebookAction(createApi(), process.env, event.body ?? {}); }
    catch { return { message: 'تعذّر إكمال التوصيل، ابدأ من جديد' }; }
  }
  if (action === 'deliver' && !trialOrigin(process.env)) return { message: 'مفيش إرسال لفيسبوك' };
  if (['preview', 'deliver', 'takeover', 'page-preview', 'page-takeover'].includes(String(action))) {
    try { return await reviewReply(createApi(), process.env, event.body ?? {}); } catch { return { message: 'تعذّرت المراجعة، اتأكد من الاتصال وافحص الردود' }; }
  }
  if (['health', 'start', 'finish', 'revoke'].includes(String(action))) {
    try { return await sessionAction(createApi(), process.env, event.body ?? {}); } catch { return { message: 'تعذّر الاتصال، اتأكد تاني' }; }
  }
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
