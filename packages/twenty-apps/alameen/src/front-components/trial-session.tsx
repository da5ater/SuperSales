import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useRef, useState } from 'react';

import { type Account, type Health, type Result } from 'src/connections/trial';
import { callRoute } from 'src/front-components/app-route';

export const TrialSession = ({ account, health }: { account: Account; health?: Health }) => {
  const { dir, t, en, locale } = useOfficeLanguage();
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
        { ...pending, message: answer.message || t('راجع صلاحية الدخول', 'Check your sign-in permissions') });
    } catch {
      setPending({ ...pending, message: t('تعذّر الاتصال، جرّب تاني', 'Could not connect. Try again.') });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <div dir={dir} style={{ direction: dir, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
    {health && <span>{health.warning ? reportText(health.warning, en) : t('الجلسة التجريبية شغالة', 'Test session active')}{health.lastAlive && <> {t('· آخر اتصال', '· Last connection')} <bdi>{new Date(health.lastAlive).toLocaleString(locale)}</bdi></>}</span>}
    {!health?.managed && <>
      <button type="button" disabled={busy} data-testid={'trial-start-' + account} onClick={() => void run('start')}>
        {account === 'page' ? t('متابعة مع فيسبوك (تجربة)', 'Continue with Facebook (test)') : t('دخول فيفيا (تجربة)', 'Sign in to Vivia (test)')}
      </button>
      {pending.url && <>
        <a href={pending.url} target="_blank" rel="noopener noreferrer" data-testid={'trial-open-' + account}>{t('افتح نافذة الموافقة', 'Open the consent window')}</a>
        <button type="button" disabled={busy} data-testid={'trial-finish-' + account} onClick={() => void run('finish')}>{t('كمّل بعد الموافقة', 'Continue after approval')}</button>
      </>}
      <button type="button" disabled={busy} data-testid={'trial-revoke-' + account} onClick={() => void run('revoke')}>{t('إلغاء الجلسة', 'End session')}</button>
    </>}
    <span role="status">{busy ? t('لحظة…', 'Please wait…') : pending.message && reportText(pending.message, en)}</span>
  </div>;
};
