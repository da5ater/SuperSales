import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { facebookReturn } from 'src/connections/facebook-consent';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: RoutePayload<unknown>) => {
  try {
    const locale = await facebookReturn(createApi(), process.env, event.queryStringParameters ?? {});
    if (locale === 'en') return 'Return to Connections in the original window to continue or start again.';
    return 'ارجع لشاشة الاتصالات في النافذة الأصلية عشان تكمّل أو تبدأ من جديد.';
  } catch {
    return 'تعذّر تأكيد الطلب. ارجع لشاشة الاتصالات وابدأ من جديد.';
  }
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_CONNECTIONS.facebookReturn,
  name: 'facebook-return',
  description: 'Receive a short-lived Facebook authorization response for the initiating operator',
  timeoutSeconds: 10,
  handler,
  httpRouteTriggerSettings: { path: '/facebook-return', httpMethod: 'GET', isAuthRequired: false },
});
