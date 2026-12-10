import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar, useSelectedRecordIds } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { SEEN_BY_FRONT_COMPONENT } from 'src/ids';
import { type Viewer } from 'src/pulse/io';

// شافه on a listing's page: opening the page marks the signed-in user as having seen the listing (so it leaves
// their جديد strip however they got here), and the widget lists who has seen it.

const styles = {
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', boxSizing: 'border-box', width: '100%' },
  chip: { fontSize: 12, padding: '2px 8px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap' },
  muted: { fontSize: 12, color: '#6b7280' },
} as const;

const SeenBy = () => {
  const [recordId] = useSelectedRecordIds();
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!recordId) return;
    let cancelled = false;
    void (async () => {
      try {
        const answer = await callRoute<{ ok: boolean; reason?: string; seenBy?: Viewer[] }>('/new-listings/seen', { listingId: recordId });
        if (cancelled) return;
        if (!answer.ok) throw new Error(answer.reason ?? 'مقدرتش أسجل إنك شفت العرض');
        setViewers(answer.seenBy ?? []);
      } catch (error) {
        if (cancelled) return;
        // An error is not "nobody has seen it": say so, and keep the list out.
        enqueueSnackbar({ message: `مقدرتش أحمل مين شاف العرض: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [recordId]);

  return (
    <div style={styles.root} dir="rtl" data-testid="seen-by">
      {viewers === null && !failed ? <span style={styles.muted}>بحمّل...</span> : null}
      {failed ? <span style={styles.muted} data-testid="seen-by-error">مش قادر أحمّل المشاهدات</span> : null}
      {viewers?.length === 0 ? <span style={styles.muted}>محدش شافه لسه</span> : null}
      {viewers?.map((viewer) => (
        <span key={viewer.name + viewer.seenAt} style={styles.chip} data-testid="seen-by-name">
          <bdi>{viewer.name || 'مستخدم'}</bdi>
        </span>
      ))}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: SEEN_BY_FRONT_COMPONENT,
  name: 'seen-by-front-component',
  description: 'شافه: marks the listing seen by the signed-in user and lists who has seen it',
  component: SeenBy,
});
