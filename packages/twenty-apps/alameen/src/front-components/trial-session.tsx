import { useRef, useState } from 'react';

import { type Account, type Health, type Result } from 'src/connections/trial';
import { callRoute } from 'src/front-components/app-route';

export const TrialSession = ({ account, health }: { account: Account; health?: Health }) => {
  const [pending, setPending] = useState<Result>({});
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async (action: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const answer = await callRoute<Result>('/connections/page-feed', { account, action, challenge: pending.challenge });
      setPending(answer.url || answer.done ? answer :
        { ...pending, message: answer.message || 'راجع صلاحية الدخول' });
    } catch {
      setPending({ ...pending, message: 'تعذّر الاتصال، جرّب تاني' });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <div dir="rtl" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
    {health && <span>{health.warning ?? 'الجلسة التجريبية شغالة'}{health.lastAlive && <> · آخر اتصال <bdi>{new Date(health.lastAlive).toLocaleString('ar-EG')}</bdi></>}</span>}
    {!health?.managed && <>
      <button type="button" disabled={busy} data-testid={'trial-start-' + account} onClick={() => void run('start')}>
        {account === 'page' ? 'متابعة مع فيسبوك (تجربة)' : 'دخول فيفيا (تجربة)'}
      </button>
      {pending.url && <>
        <a href={pending.url} target="_blank" rel="noopener noreferrer" data-testid={'trial-open-' + account}>افتح نافذة الموافقة</a>
        <button type="button" disabled={busy} data-testid={'trial-finish-' + account} onClick={() => void run('finish')}>كمّل بعد الموافقة</button>
      </>}
      <button type="button" disabled={busy} data-testid={'trial-revoke-' + account} onClick={() => void run('revoke')}>إلغاء الجلسة</button>
    </>}
    <span role="status">{busy ? 'لحظة…' : pending.message}</span>
  </div>;
};
