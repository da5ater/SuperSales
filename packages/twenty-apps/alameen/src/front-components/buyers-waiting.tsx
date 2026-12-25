import { useEffect, useState } from 'react';
import { AppPath, enqueueSnackbar, navigate, useSelectedRecordIds } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type WaitingBuyer } from 'src/jobs/buyers-waiting';

// مستنيين ده (#66): how many buyers are looking for exactly this listing or property, from their open Matches,
// and who they are. A buyer's chip opens their page. The Listing and Property pages each have their own
// front component around this one, since a component cannot tell which object its page shows.

// Arabic counts its nouns: one and two have their own forms, 3 to 10 take the plural, 11 and up the singular.
export const headline = (count: number, en = false): string => {
  if (en) {
    if (count === 0) return 'No buyers are looking for this right now';
    if (count === 1) return 'One buyer is looking for exactly this';
    return `${count} buyers are looking for exactly this`;
  }
  if (count === 0) return 'مفيش مشتري مستني حاجة زي دي دلوقتي';
  if (count === 1) return 'مشتري واحد بيدوّر على حاجة زي دي بالظبط';
  if (count === 2) return 'مشتريين بيدوّروا على حاجة زي دي بالظبط';
  return `${count} ${count <= 10 ? 'مشترين' : 'مشتري'} بيدوّروا على حاجة زي دي بالظبط`;
};

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 14, fontWeight: 600, color: '#111827' },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: { fontSize: 12, padding: '2px 8px', borderRadius: 10, border: 'none', background: '#ecfdf5', color: '#065f46', cursor: 'pointer', fontFamily: 'inherit' },
  note: { color: '#6b7280', marginInlineStart: 4 },
  muted: { fontSize: 12, color: '#6b7280' },
} as const;

export const BuyersWaiting = ({ kind }: { kind: 'listing' | 'property' }) => {
  const { t, dir, en } = useOfficeLanguage();
  const FIT_LABEL: Record<WaitingBuyer['fit'], string | null> = {
    EXACT: null,
    OVER_BUDGET: t('فوق الميزانية', 'Over budget'),
    PRICE_UNKNOWN: t('السعر مش معروف', 'Price unknown'),
    OTHER_CURRENCY: t('بعملة تانية', 'Different currency'),
  };
  const STATUS_LABEL: Partial<Record<WaitingBuyer['status'], string>> = { OFFERED: t('اتعرضت عليه', 'Offered'), INTERESTED: t('مهتم', 'Interested') };
  const [recordId] = useSelectedRecordIds();
  const [buyers, setBuyers] = useState<WaitingBuyer[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!recordId) return;
    // Another record, or a retry: nothing from the last answer stays on screen.
    setBuyers(null);
    setFailed(false);
    let cancelled = false;
    void (async () => {
      try {
        const answer = await callRoute<{ ok: boolean; reason?: string; buyers?: WaitingBuyer[] }>('/buyers-waiting', { kind, recordId });
        if (cancelled) return;
        if (!answer.ok) throw new Error(answer.reason ? widgetLabel(answer.reason, en) : t('مقدرتش أعدّ المشترين', 'Could not count buyers'));
        setBuyers(answer.buyers ?? []);
      } catch (error) {
        if (cancelled) return;
        // An error is not "nobody is waiting": say so, and show no count.
        enqueueSnackbar({ message: t('مقدرتش أحمّل المشترين المستنيين: ', 'Could not load waiting buyers. ') + (error instanceof Error ? error.message : String(error)), variant: 'error' });
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, recordId]);

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="buyers-waiting">
      {buyers === null && !failed ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {failed ? <span style={styles.muted} data-testid="buyers-waiting-error">{t('مش قادر أحمّل المشترين المستنيين', 'Could not load waiting buyers')}</span> : null}
      {buyers ? (
        <span style={styles.headline} data-testid="buyers-waiting-count">
          {headline(buyers.length, en)}
        </span>
      ) : null}
      {buyers?.length ? (
        <div style={styles.chips}>
          {buyers.map((buyer) => {
            const note = [FIT_LABEL[buyer.fit], STATUS_LABEL[buyer.status]].filter(Boolean).join(t('، ', ', '));
            return (
              <button
                key={buyer.id}
                type="button"
                style={styles.chip}
                data-testid="buyers-waiting-buyer"
                onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'person', objectRecordId: buyer.id })}
              >
                <bdi>{buyer.name || t('مشتري من غير اسم', 'Unnamed buyer')}</bdi>
                {note ? <span style={styles.note}>({note})</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
