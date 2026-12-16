import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { FUNNEL_RATES_FRONT_COMPONENT } from 'src/ids';
import { type FunnelRates, SIGNIFICANT_CALLS, type StepRate } from 'src/jobs/funnel-rates';

// النسب on القمع: the close rate, and for buyers and sellers the share of people who moved on from each step.
// Loads once; the numbers are as fresh as the page.

const styles = {
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', width: '100%' },
  close: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  tables: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  table: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 320px' },
  heading: { fontWeight: 600, fontSize: 14 },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 13 },
} as const;

const percent = (rate: number | null) => (rate === null ? '-' : `${Math.round(rate * 100)}%`);

const Table = ({ side, title, steps, total }: { side: 'buyer' | 'seller'; title: string; steps: StepRate[]; total: StepRate | null }) => (
  <div style={styles.table}>
    <span style={styles.heading}>{title}</span>
    {steps.map((step) => (
      <div key={step.from} style={styles.row} data-testid={`funnel-rate-${side}-${step.from}`}>
        <span>{step.fromLabel} ← {step.toLabel}</span>
        <span>{step.advanced}/{step.reached}</span>
        <span>{percent(step.rate)}</span>
      </div>
    ))}
    {total ? (
      <div style={{ ...styles.row, fontWeight: 600 }} data-testid={`funnel-rate-${side}-total`}>
        <span>{total.fromLabel} ← {total.toLabel}</span>
        <span>{total.advanced}/{total.reached}</span>
        <span>{percent(total.rate)}</span>
      </div>
    ) : null}
  </div>
);

const FunnelRatesWidget = () => {
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [rates, setRates] = useState<FunnelRates | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ rates: FunnelRates | null }>('/funnel-rates', {})
      .then((answer) => setRates(answer.rates))
      .catch((error: unknown) => {
        setRates('failed');
        enqueueSnackbar({ message: `مقدرتش أحمل النسب: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, []);

  const loaded = typeof rates === 'object' && rates !== null ? rates : null;

  return (
    <div style={styles.root} dir="rtl" data-testid="funnel-rates">
      {rates === undefined ? <span style={styles.muted}>بحمّل...</span> : null}
      {rates === null ? <span style={styles.muted}>النسب مش متاحة ليك</span> : null}
      {rates === 'failed' ? <span style={styles.muted}>مقدرتش أحمل النسب، جرب تعمل refresh</span> : null}
      {loaded ? (
        <>
          <div data-testid="funnel-rates-close">
            <span style={styles.close}>
              نسبة القفل {percent(loaded.close.rate)} ({loaded.close.won} من {loaded.close.decided} مكالمات)
            </span>
            {loaded.close.significant ? null : <div style={styles.muted}>لسه قليل، محتاج {SIGNIFICANT_CALLS} مكالمة على الأقل</div>}
          </div>
          <div style={styles.tables}>
            <Table side="buyer" title="المشترين" steps={loaded.buyer} total={loaded.buyerTotal} />
            <Table side="seller" title="البايعين" steps={loaded.seller} total={loaded.sellerTotal} />
          </div>
        </>
      ) : null}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: FUNNEL_RATES_FRONT_COMPONENT,
  name: 'funnel-rates-front-component',
  description: 'النسب: close rate and the share of people who moved on from each step, on القمع',
  component: FunnelRatesWidget,
});
