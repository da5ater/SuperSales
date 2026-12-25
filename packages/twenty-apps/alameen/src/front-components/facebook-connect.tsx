import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { type FacebookResult, type FacebookSetup } from 'src/connections/facebook-consent';
import { callRoute } from 'src/front-components/app-route';

type Page = { id: string; name: string };
type Step =
  | { kind: 'idle' }
  | { kind: 'consent'; challenge: string; url: string }
  | { kind: 'choose'; challenge: string; pages: Page[]; selected?: string }
  | { kind: 'saved'; pageId: string };

const button = { font: 'inherit', padding: '6px 10px', borderRadius: 6, border: '1px solid #9ca3af', background: '#fff', cursor: 'pointer', overflowWrap: 'anywhere' } as const;
const primary = { ...button, background: '#2563eb', color: '#fff', borderColor: '#2563eb' };

export const FacebookConnect = ({ setup, refresh, children }: {
  setup: FacebookSetup;
  refresh: () => Promise<void>;
  children: ReactNode;
}) => {
  const { dir, t, en } = useOfficeLanguage();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (step.kind !== 'saved') return;
    const timer = setTimeout(async () => {
      await refresh();
      setStep({ kind: 'idle' });
    }, 12_000);
    return () => clearTimeout(timer);
  }, [step, refresh]);

  const run = async (action: 'facebook-start' | 'facebook-pages' | 'facebook-confirm' | 'facebook-cancel') => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = await callRoute<FacebookResult>('/connections/page-feed', {
        action,
        challenge: 'challenge' in step ? step.challenge : undefined,
        ...(action === 'facebook-start' ? { ...setup, locale: en ? 'en' : 'ar-SA' } : { pageId: step.kind === 'choose' ? step.selected : undefined }),
      });
      if ('message' in result) {
        setMessage(result.message);
      } else if ('url' in result) {
        setStep({ kind: 'consent', challenge: result.challenge, url: result.url });
      } else if ('pages' in result && step.kind === 'consent') {
        setStep({ kind: 'choose', challenge: step.challenge, pages: result.pages });
      } else if ('done' in result && result.pageId) {
        setStep({ kind: 'saved', pageId: result.pageId });
      } else if ('done' in result) {
        setMessage(t('اتلغت المحاولة.', 'Connection cancelled.'));
      } else {
        setMessage(t('راجع صلاحية التوصيل واضغط «اتأكد تاني».', 'Check your permissions and select “Check again”.'));
      }
    } catch {
      setMessage(t('الاتصال اتقطع. اضغط «اتأكد تاني» وراجع حالة الصفحة.', 'Connection lost. Select “Check again” and check the page status.'));
    } finally {
      if (action === 'facebook-cancel') setStep({ kind: 'idle' });
      lock.current = false;
      setBusy(false);
    }
  };

  const local = setup.mode === 'local';
  const pending = step.kind === 'consent' || step.kind === 'choose';

  return (
    <div
      dir={dir}
      style={{ direction: dir, display: 'flex', flexDirection: 'column', gap: 6, overflowWrap: 'anywhere' }}
      onKeyDown={(event) => {
        if (!pending || event.key !== 'Escape' || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        void run('facebook-cancel');
      }}
    >
      {step.kind !== 'saved' && children}
      <span data-testid="facebook-setup">
        {setup.mode === 'missing' ? reportText(setup.message, en) : local ? t('محاكاة محلية فقط، مفيش دخول حقيقي لفيسبوك.', 'Local simulation only. You will not sign in to Facebook.') : t('تسجيل الدخول الرسمي من فيسبوك', 'Official Facebook sign-in')}
      </span>
      {step.kind === 'idle' && setup.mode !== 'missing' && (
        <button type="button" style={primary} disabled={busy} data-testid="facebook-start" onClick={() => void run('facebook-start')}>
          {local ? t('تجربة توصيل الصفحة محليًا', 'Test the page connection locally') : t('وصّل الصفحة بفيسبوك', 'Connect the page to Facebook')}
        </button>
      )}
      {step.kind === 'consent' && <>
        <a href={step.url} target="_blank" rel="noopener noreferrer" data-testid="facebook-open">
          {local ? t('افتح الموافقة المحلية في نافذة جديدة', 'Open local consent in a new window') : t('تابع مع فيسبوك في نافذة جديدة', 'Continue with Facebook in a new window')}
        </a>
        <span>{t('بعد الموافقة ارجع هنا واختار صفحة المكتب. لو قفلت النافذة، الغِ المحاولة وابدأ من جديد.', 'After granting access, come back here and select your office page. If you closed the window, cancel and start again.')}</span>
        <button type="button" style={primary} disabled={busy} data-testid="facebook-pages" onClick={() => void run('facebook-pages')}>
          {t('اعرض صفحاتي بعد الموافقة', 'Show my pages after approval')}
        </button>
      </>}
      {step.kind === 'choose' && <>
        <strong>{step.pages.length ? t('اختار صفحة المكتب اللي بتديرها', 'Choose the office page you manage') : t('صفحة المكتب مش موجودة. الغِ المحاولة وراجع صلاحيات إدارة الصفحة.', 'Office page missing. Cancel and check your page management permissions.')}</strong>
        {step.pages.map(({ id, name }) => (
          <button
            type="button"
            key={id}
            data-testid={`facebook-page-${id}`}
            aria-pressed={step.selected === id}
            style={{ ...button, textAlign: 'start', background: step.selected === id ? '#dbeafe' : '#fff' }}
            disabled={busy}
            onClick={() => { if (!lock.current) setStep({ ...step, selected: id }); }}
          >
            {step.selected === id && '✓ '}<bdi>{name}</bdi> · <bdi>{id}</bdi>
          </button>
        ))}
        <button type="button" style={primary} disabled={!step.selected || busy} data-testid="facebook-confirm" onClick={() => void run('facebook-confirm')}>
          {t('أكّد توصيل الصفحة', 'Confirm page connection')}
        </button>
      </>}
      {pending && (
        <button type="button" style={button} disabled={busy} data-testid="facebook-cancel" onClick={() => void run('facebook-cancel')}>
          {t('إلغاء المحاولة', 'Cancel connection')}
        </button>
      )}
      <span role="status" data-testid="facebook-status">
        {busy ? t('لحظة…', 'Please wait…') : step.kind === 'saved' ? <>{t('اتحفظ اتصال الصفحة', 'Saved the connection for page')} <bdi>{step.pageId}</bdi>{t('. بنتأكد من صلاحيات التعليقات…', '. Checking comment permissions…')}</> : reportText(message, en)}
      </span>
    </div>
  );
};
