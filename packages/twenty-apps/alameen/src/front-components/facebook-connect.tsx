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
        pageId: step.kind === 'choose' ? step.selected : undefined,
      });
      if ('message' in result) {
        if (action === 'facebook-cancel') setStep({ kind: 'idle' });
        setMessage(result.message);
      } else if ('url' in result) {
        setStep({ kind: 'consent', challenge: result.challenge, url: result.url });
      } else if ('pages' in result && step.kind === 'consent') {
        setStep({ kind: 'choose', challenge: step.challenge, pages: result.pages });
      } else if ('done' in result && result.pageId) {
        setStep({ kind: 'saved', pageId: result.pageId });
      } else if ('done' in result) {
        setStep({ kind: 'idle' });
        setMessage('اتلغت المحاولة.');
      } else {
        setMessage('راجع صلاحية التوصيل واضغط «اتأكد تاني».');
      }
    } catch {
      if (action === 'facebook-cancel') setStep({ kind: 'idle' });
      setMessage('الاتصال اتقطع. اضغط «اتأكد تاني» وراجع حالة الصفحة.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const local = setup.mode === 'local';
  const pending = step.kind === 'consent' || step.kind === 'choose';

  return (
    <div
      dir="rtl"
      style={{ display: 'flex', flexDirection: 'column', gap: 6, overflowWrap: 'anywhere' }}
      onKeyDown={(event) => {
        if (!pending || event.key !== 'Escape' || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        void run('facebook-cancel');
      }}
    >
      {step.kind !== 'saved' && children}
      <span data-testid="facebook-setup">
        {setup.mode === 'missing' ? setup.message : local ? 'محاكاة محلية فقط، مفيش دخول حقيقي لفيسبوك.' : 'تسجيل الدخول الرسمي من فيسبوك'}
      </span>
      {step.kind === 'idle' && setup.mode !== 'missing' && (
        <button type="button" style={primary} disabled={busy} data-testid="facebook-start" onClick={() => void run('facebook-start')}>
          {local ? 'تجربة توصيل الصفحة محليًا' : 'وصّل الصفحة بفيسبوك'}
        </button>
      )}
      {step.kind === 'consent' && <>
        <a href={step.url} target="_blank" rel="noopener noreferrer" data-testid="facebook-open">
          {local ? 'افتح الموافقة المحلية في نافذة جديدة' : 'تابع مع فيسبوك في نافذة جديدة'}
        </a>
        <span>بعد الموافقة ارجع هنا واختار صفحة المكتب. لو قفلت النافذة، الغِ المحاولة وابدأ من جديد.</span>
        <button type="button" style={primary} disabled={busy} data-testid="facebook-pages" onClick={() => void run('facebook-pages')}>
          اعرض صفحاتي بعد الموافقة
        </button>
      </>}
      {step.kind === 'choose' && <>
        <strong>{step.pages.length ? 'اختار صفحة المكتب اللي بتديرها' : 'صفحة المكتب مش موجودة. الغِ المحاولة وراجع صلاحيات إدارة الصفحة.'}</strong>
        {step.pages.map(({ id, name }) => (
          <button
            type="button"
            key={id}
            data-testid={`facebook-page-${id}`}
            aria-pressed={step.selected === id}
            style={{ ...button, textAlign: 'right', background: step.selected === id ? '#dbeafe' : '#fff' }}
            disabled={busy}
            onClick={() => { if (!lock.current) setStep({ ...step, selected: id }); }}
          >
            {step.selected === id && '✓ '}<bdi>{name}</bdi> · <bdi>{id}</bdi>
          </button>
        ))}
        <button type="button" style={primary} disabled={!step.selected || busy} data-testid="facebook-confirm" onClick={() => void run('facebook-confirm')}>
          أكّد توصيل الصفحة
        </button>
      </>}
      {pending && (
        <button type="button" style={button} disabled={busy} data-testid="facebook-cancel" onClick={() => void run('facebook-cancel')}>
          إلغاء المحاولة
        </button>
      )}
      <span role="status" data-testid="facebook-status">
        {busy ? 'لحظة…' : step.kind === 'saved' ? <>اتحفظ اتصال الصفحة <bdi>{step.pageId}</bdi>. بنتأكد من صلاحيات التعليقات…</> : message}
      </span>
    </div>
  );
};
