import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useSelectedRecordIds } from 'twenty-sdk/front-component';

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

  useEffect(() => {
    if (!recordId) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`${process.env.TWENTY_API_URL ?? ''}/s/new-listings/seen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}` },
          body: JSON.stringify({ listingId: recordId }),
        });
        const answer = (await response.json()) as { seenBy?: Viewer[] };
        if (!cancelled) setViewers(answer.seenBy ?? []);
      } catch {
        if (!cancelled) setViewers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [recordId]);

  return (
    <div style={styles.root} dir="rtl" data-testid="seen-by">
      {viewers === null ? <span style={styles.muted}>بحمّل...</span> : null}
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
