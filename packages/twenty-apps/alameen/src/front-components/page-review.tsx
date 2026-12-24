import { useRef, useState } from 'react';

import { type Review } from 'src/connections/page-answer';
import { callRoute } from 'src/front-components/app-route';

export const PageReview = ({ id, mapping, version, configured = false }: { configured?: boolean; id: string; mapping: string; version: string }) => {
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
      setResult({ version, review: next.message ? next : { message: 'راجع صلاحيات الحساب' } });
    } catch {
      setResult({ version, review: { message: 'تعذّر التأكيد، راجع الردود الأول' } });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <div dir="rtl" onKeyDown={(event) => {
    if (event.key !== 'Escape' || event.repeat || !result?.approved || !review?.revision) return;
    event.preventDefault();
    event.stopPropagation();
    approve(false);
  }} style={{ minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, overflowWrap: 'anywhere' }} data-testid={'page-review-' + id}>
    <button type="button" disabled={busy} onClick={() => void run('preview')}>{configured ? 'راجع الرد المقترح' : 'راجع الرد التجريبي'}</button>
    <span role="status">{busy ? 'براجع…' : result?.approved && review?.revision ? 'المسودة معتمدة. لسه مفيش إرسال.' : review?.message}</span>
    {review?.parent && <span>تحت التعليق <bdi>{review.parent}</bdi></span>}
    {!configured && review?.receipt && <span>رقم الرد <bdi>{review.receipt}</bdi></span>}
    {review?.text && <>
      <span>{review.source}</span>
      <strong>{review.text}</strong>
      {!configured && review.revision && (result?.approved ? <>
        <button type="button" disabled={busy} onClick={() => approve(false)}>إلغاء الاعتماد</button>
        <button type="button" disabled={busy} onClick={() => void run('deliver')}>جرّب الرد محليًا</button>
      </> : <button type="button" disabled={busy} onClick={() => approve(true)}>اعتمد المسودة</button>)}
    </>}
    {review?.canTakeOver && <button type="button" disabled={busy} onClick={() => void run('takeover')}>هرد بنفسي</button>}
  </div>;
};
