import { type DecisionSpec } from 'src/command-center/contract';
import { mayConnect } from 'src/connections/io';
import { trialHealth, trialOrigin } from 'src/connections/trial';
import { uid } from 'src/ids';

export const reconnect: DecisionSpec = {
  label: 'جدّد الاتصال التجريبي', urgency: 4, approve: null,
  access: { objects: [], fields: [], money: [] },
  read: async (api, now) => {
    if (!trialOrigin(process.env) || !await mayConnect(api)) return [];
    const health = await trialHealth(process.env, now);
    return health.filter((item) => item.warning).map(({ account, warning, managed }) => ({
      recordId: uid('trial.' + account), version: uid(account + warning + now.toISOString().slice(0, 10)),
      line: account === 'page' ? 'تعليقات صفحة فيسبوك' : 'بروفايل فيفيا', detail: warning,
      money: { amount: null, currency: null }, dueAt: now.toISOString(),
      open: { subject: 'connection' as const, id: managed ? 'managed-page' : account },
    }));
  },
};
