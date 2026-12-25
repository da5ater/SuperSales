import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useRef, useState } from 'react';

import { type Review } from 'src/connections/page-answer';
import { callRoute } from 'src/front-components/app-route';

export const PageReview = ({ id, mapping, version, configured = false }: { configured?: boolean; id: string; mapping: string; version: string }) => {
  const { dir, t, en } = useOfficeLanguage();
  const [result, setResult] = useState<{ version: string; review: Review; approved?: boolean } | null>(null);
  // A peer's claim retires the preview. Keep receipts and delivery warnings
  // for this exact question, but never carry an action across revisions.
  const review = result && result.version !== version && (result.review.text || result.review.canTakeOver)
    ? null : result?.review;
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const approval = useRef<Review | null>(null);
  const approve = (approved: boolean) => {
    if (!review?.revision || lock.current) return;
    approval.current = approved ? review : null;
    setResult({ version, review, approved });
  };
  const run = async (action: string) => {
    if (lock.current || (action === 'deliver' && (configured || !review || approval.current !== review))) return;
    approval.current = null;
    lock.current = true;
    setBusy(true);
    try {
      const next = await callRoute<Review>('/connections/page-feed', configured
        ? { id, mapping, action: 'page-' + action, reviewKey: review?.reviewKey }
        : { id, mapping, action, revision: review?.revision });
      setResult({ version, review: next.message ? next : { message: t('راجع صلاحيات الحساب', 'Check your account permissions') } });
    } catch {
      setResult({ version, review: { message: t('تعذّر التأكيد، راجع الردود الأول', 'Could not confirm. Check the replies first.') } });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <div dir={dir} onKeyDown={(event) => {
    if (event.key !== 'Escape' || event.repeat || !result?.approved || !review?.revision) return;
    event.preventDefault();
    event.stopPropagation();
    approve(false);
  }} style={{ direction: dir, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, overflowWrap: 'anywhere' }} data-testid={'page-review-' + id}>
    <button type="button" disabled={busy} onClick={() => void run('preview')}>{configured ? t('راجع الرد المقترح', 'Review suggested reply') : t('راجع الرد التجريبي', 'Review test reply')}</button>
    <span role="status">{busy ? t('براجع…', 'Reviewing…') : result?.approved && review?.revision ? t('المسودة معتمدة. لسه مفيش إرسال.', 'Draft approved. Nothing sent yet.') : review && reportText(review.message, en)}</span>
    {review?.parent && <span>{t('تحت التعليق', 'Under comment')} <bdi>{review.parent}</bdi></span>}
    {!configured && review?.receipt && <span>{t('رقم الرد', 'Reply ID')} <bdi>{review.receipt}</bdi></span>}
    {review?.text && <>
      <span>{review.source && reportText(review.source, en)}</span>
      <strong><bdi>{review.text}</bdi></strong>
      {!configured && review.revision && (result?.approved ? <>
        <button type="button" disabled={busy} onClick={() => approve(false)}>{t('إلغاء الاعتماد', 'Withdraw approval')}</button>
        <button type="button" disabled={busy} onClick={() => void run('deliver')}>{t('جرّب الرد محليًا', 'Test the reply locally')}</button>
      </> : <button type="button" disabled={busy} onClick={() => approve(true)}>{t('اعتمد المسودة', 'Approve draft')}</button>)}
    </>}
    {review?.canTakeOver && <button type="button" disabled={busy} onClick={() => void run('takeover')}>{t('هرد بنفسي', 'Reply myself')}</button>}
  </div>;
};
