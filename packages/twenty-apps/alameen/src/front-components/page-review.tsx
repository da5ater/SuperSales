import { useRef, useState } from 'react';

import { type Review } from 'src/connections/page-answer';
import { callRoute } from 'src/front-components/app-route';

export const PageReview = ({ id, mapping, version }: { id: string; mapping: string; version: string }) => {
  const [result, setResult] = useState<{ version: string; review: Review } | null>(null);
  // A peer's claim retires the preview. Keep receipts and delivery warnings
  // for this exact question, but never carry an action across revisions.
  const review = result && result.version !== version && (result.review.text || result.review.canTakeOver)
    ? null : result?.review;
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async (action: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const next = await callRoute<Review>('/connections/page-feed', { id, mapping, action, revision: review?.revision });
      setResult({ version, review: next.message ? next : { message: 'راجع صلاحيات الحساب' } });
    } catch {
      setResult({ version, review: { message: 'تعذّر التأكيد، راجع الردود الأول' } });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, overflowWrap: 'anywhere' }} data-testid={'page-review-' + id}>
    <button type="button" disabled={busy} onClick={() => void run('preview')}>راجع الرد التجريبي</button>
    <span role="status">{busy ? 'براجع…' : review?.message}</span>
    {review?.parent && <span>تحت التعليق <bdi>{review.parent}</bdi></span>}
    {review?.receipt && <span>رقم الرد <bdi>{review.receipt}</bdi></span>}
    {review?.text && <>
      <span>{review.source}</span>
      <strong>{review.text}</strong>
      <button type="button" disabled={busy} onClick={() => void run('deliver')}>اعتمد وجرّب الرد محليًا</button>
    </>}
    {review?.canTakeOver && <button type="button" disabled={busy} onClick={() => void run('takeover')}>هرد بنفسي</button>}
  </div>;
};
