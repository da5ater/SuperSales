import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { FUNNEL_RATES_FRONT_COMPONENT } from 'src/ids';
import { type FunnelRates, SIGNIFICANT_CALLS, type StepRate } from 'src/jobs/funnel-rates';

// النسب on القمع: the close rate, and for buyers and sellers the share of people who moved on from each step.
// Loads once; the numbers are as fresh as the page.

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', width: '100%' },
  close: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  tables: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  table: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 320px' },
  heading: { fontWeight: 600, fontSize: 14 },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 13 },
} as const;

const percent = (rate: number | null) => (rate === null ? '-' : `${Math.round(rate * 100)}%`);

const Table = ({ side, title, steps, total }: { side: 'buyer' | 'seller'; title: string; steps: StepRate[]; total: StepRate | null }) => {
  const { en, t } = useOfficeLanguage();
  return (
    <div style={styles.table}>
      <span style={styles.heading}>{title}</span>
      {steps.map((step) => (
        <div key={step.from} style={styles.row} data-testid={`funnel-rate-${side}-${step.from}`}>
          <span>{reportText(step.fromLabel, en)} {t('←', '→')} {reportText(step.toLabel, en)}</span>
          <bdi dir="ltr">{step.advanced}/{step.reached}</bdi>
          <span>{percent(step.rate)}</span>
        </div>
      ))}
      {total ? (
        <div style={{ ...styles.row, fontWeight: 600 }} data-testid={`funnel-rate-${side}-total`}>
          <span>{reportText(total.fromLabel, en)} {t('←', '→')} {reportText(total.toLabel, en)}</span>
          <bdi dir="ltr">{total.advanced}/{total.reached}</bdi>
          <span>{percent(total.rate)}</span>
        </div>
      ) : null}
    </div>
  );
};

const FunnelRatesWidget = () => {
  const { dir, t } = useOfficeLanguage();
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [rates, setRates] = useState<FunnelRates | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ rates: FunnelRates | null }>('/funnel-rates', {})
      .then((answer) => setRates(answer.rates))
      .catch((error: unknown) => {
        setRates('failed');
        enqueueSnackbar({ message: `${t('مقدرتش أحمل النسب', 'Could not load rates')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, [t]);

  const loaded = typeof rates === 'object' && rates !== null ? rates : null;

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="funnel-rates">
      {rates === undefined ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {rates === null ? <span style={styles.muted}>{t('النسب مش متاحة ليك', 'You do not have access to these rates')}</span> : null}
      {rates === 'failed' ? <span style={styles.muted}>{t('مقدرتش أحمل النسب، جرب تعمل refresh', 'Could not load rates. Refresh the page.')}</span> : null}
      {loaded ? (
        <>
          <div data-testid="funnel-rates-close">
            <span style={styles.close}>
              {t('نسبة القفل', 'Close rate')} {percent(loaded.close.rate)} ({loaded.close.won} {t('من', 'of')} {loaded.close.decided} {t('مكالمات)', 'calls)')}
            </span>
            {loaded.close.significant ? null : <div style={styles.muted}>{t('لسه قليل، محتاج', 'Small sample. At least')} {SIGNIFICANT_CALLS} {t('مكالمة على الأقل', 'calls needed')}</div>}
          </div>
          <div style={styles.tables}>
            <Table side="buyer" title={t('المشترين', 'Buyers')} steps={loaded.buyer} total={loaded.buyerTotal} />
            <Table side="seller" title={t('البايعين', 'Sellers')} steps={loaded.seller} total={loaded.sellerTotal} />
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
