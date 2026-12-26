import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { BuyerCoverage, BuyerTimeline } from 'src/front-components/buyer-history';
import { reportText } from 'src/front-components/report-language';
import { ScriptPanel } from 'src/front-components/script-panel';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { FUNNEL_RATES_FRONT_COMPONENT } from 'src/ids';
import { type BuyerHistory } from 'src/jobs/buyer-history';
import { type CloseRate, type FunnelRates, SIGNIFICANT_CALLS, type StepRate } from 'src/jobs/funnel-rates';

type Report = { rates: FunnelRates | null; history: BuyerHistory | null };

const styles = {
  root: { fontFamily: 'inherit', fontSize: 13, lineHeight: 1.5, padding: 12, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', width: '100%', overflowWrap: 'anywhere' },
  muted: { fontSize: 12 },
  tables: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  table: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 320px', minWidth: 0 },
  heading: { fontWeight: 600, fontSize: 14, margin: 0 },
  row: { display: 'grid', gridTemplateColumns: '1fr auto 5ch', gap: 8, fontVariantNumeric: 'tabular-nums' },
} as const;

const percent = (rate: number | null) => {
  if (rate === null) return '–';
  if (rate > 0 && rate < 0.01) return '<1%';
  if (rate > 0.99 && rate < 1) return '>99%';
  return `${Math.round(rate * 100)}%`;
};

const Table = ({ side, steps, total }: { side: 'buyer' | 'seller'; steps: StepRate[]; total: StepRate | null }) => {
  const { en, t } = useOfficeLanguage();
  const buyer = side === 'buyer';
  return (
    <div style={styles.table}>
      <h3 style={styles.heading}>{buyer ? t('مراحل المشترين', 'Buyer stages') : t('البايعين دلوقتي', 'Seller snapshot')}</h3>
      <span style={styles.muted}>{buyer
        ? t('اللي انتقلوا بعد كده / اللي دخلوا المرحلة بتاريخ. كل مشتري مرة في كل صف.', 'Advanced later / entered this stage with a date. Each buyer counts once per row.')
        : t('تقدير من المرحلة الحالية لكل بايع.', 'Estimates based on each seller’s current stage.')}</span>
      {(total ? [...steps, total] : steps).map((step) => {
        const key = step === total ? 'total' : step.from;
        return (
          <div key={key} style={{ ...styles.row, fontWeight: step === total ? 600 : 400 }} data-testid={`funnel-rate-${side}-${key}`}>
            <span>{reportText(step.fromLabel, en)} {t('←', '→')} {reportText(step.toLabel, en)}</span>
            <bdi dir="ltr">{step.advanced}/{step.reached}</bdi>
            <span style={{ textAlign: 'end' }}><bdi dir="ltr">{percent(step.rate)}</bdi></span>
          </div>
        );
      })}
    </div>
  );
};

const CallRate = ({ close }: { close: CloseRate }) => {
  const { t } = useOfficeLanguage();
  return (
    <div data-testid="funnel-rates-close">
      <h3 style={styles.heading}>
        {t('نسبة الحجز من المكالمات', 'Call booking rate')} · {close.decided === 0
          ? t('مفيش مكالمات محسومة، النسبة مش متاحة', 'No decided calls. Rate unavailable.')
          : <><bdi dir="ltr">{percent(close.rate)}</bdi> · {close.won} {t('حجز من', 'booked out of')} {close.decided} {t('مكالمة محسومة', 'decided calls')}</>}
      </h3>
      <div style={styles.muted}>
        {t('بنحسب كل مكالمة مؤرخة انتهت بحجز أو رفض مرة واحدة.', 'Each dated call counts once if the buyer booked or declined.')}
        {close.decided > 0 && !close.significant && t(` العينة أقل من ${SIGNIFICANT_CALLS} مكالمة.`, ` Sample below ${SIGNIFICANT_CALLS} calls.`)}
      </div>
    </div>
  );
};

const FunnelRatesWidget = () => {
  const { dir, t } = useOfficeLanguage();
  const [report, setReport] = useState<Report | 'failed'>();

  useEffect(() => {
    callRoute<Report>('/funnel-rates', {})
      .then(setReport)
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `${t('مقدرتش أحمل النسب', 'Could not load rates')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, [t]);

  const content = () => {
    if (!report) return <span role="status">{t('بحمّل...', 'Loading…')}</span>;
    if (report === 'failed') return <span role="alert">{t('مقدرتش أحمل النسب، جرب تحدّث الصفحة', 'Could not load rates. Refresh the page.')}</span>;
    const { rates, history } = report;
    if (!rates || !history) return <span>{t('النسب مش متاحة ليك', 'You do not have access to these rates')}</span>;
    return (
      <>
        <BuyerCoverage coverage={history.coverage} />
        <CallRate close={rates.close} />
        <BuyerTimeline buyers={history.buyers} />
        <ScriptPanel />
        <div style={styles.tables}>
          <Table side="buyer" steps={rates.buyer} total={rates.buyerTotal} />
          <Table side="seller" steps={rates.seller} total={rates.sellerTotal} />
        </div>
      </>
    );
  };

  return <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="funnel-rates">{content()}</div>;
};

export default defineFrontComponent({
  universalIdentifier: FUNNEL_RATES_FRONT_COMPONENT,
  name: 'funnel-rates-front-component',
  description: 'النسب: close rate and the share of people who moved on from each step, on القمع',
  component: FunnelRatesWidget,
});
