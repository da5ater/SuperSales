import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { MONTHLY_TARGET_FRONT_COMPONENT } from 'src/ids';
import { type MonthlyTarget, type MonthRow } from 'src/jobs/monthly-target';

// الهدف الشهري on الفلوس: this month's commission against the target and the pace it needs by today, then the target
// worked back into deals, booked calls and decided calls, then شهر بشهر: the commission expected from each month's
// deals against what came in that month.

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  columns: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  column: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 280px' },
  heading: { fontWeight: 600, fontSize: 14 },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 13 },
  table: { borderCollapse: 'collapse', fontSize: 13, width: '100%' },
  cell: { padding: '4px 8px', textAlign: 'start', borderBottom: '1px solid #e5e7eb' },
  headCell: { padding: '4px 8px', textAlign: 'start', borderBottom: '1px solid #d1d5db', fontWeight: 600 },
} as const;

const egp = (value: number | null, currency: string) => value === null ? '-' : `${Math.round(value).toLocaleString('en-US')} ${currency}`;
const whole = (value: number | null) => (value === null ? '-' : String(value));
const percent = (value: number | null) => (value === null ? '-' : `${Math.round(value * 100)}%`);
const ratio = (value: number | null) => (value === null ? '-' : String(Math.round(value * 10) / 10));

const Row = ({ id, label, value }: { id: string; label: string; value: string }) => (
  <div style={styles.row} data-testid={`monthly-target-${id}`}>
    <span>{label}</span>
    <bdi>{value}</bdi>
  </div>
);

// Expected and collected sit side by side but are not one deal's before and after: commission comes in weeks
// after the deal, so a month's collected is mostly earlier months' deals. The note under the table says so.
const MonthByMonth = ({ months }: { months: MonthRow[] }) => {
  const { t } = useOfficeLanguage();
  const currency = t('ج', 'EGP');
  return (
    <div style={styles.column} data-testid="monthly-target-months">
      <span style={styles.heading}>{t('شهر بشهر', 'Month by month')}</span>
      <table style={styles.table}>
        <thead>
          <tr>
            <th style={styles.headCell}>{t('الشهر', 'Month')}</th>
            <th style={styles.headCell}>{t('صفقات اتفقنا عليها', 'Deals agreed')}</th>
            <th style={styles.headCell}>{t('عمولتها المتوقعة', 'Expected commission')}</th>
            <th style={styles.headCell}>{t('اتحصّل في الشهر', 'Collected that month')}</th>
          </tr>
        </thead>
        <tbody>
          {months.map((row) => (
            <tr key={row.month} data-testid={`monthly-target-month-${row.month}`}>
              <td style={styles.cell}>
                <bdi>{row.month}</bdi>
              </td>
              <td style={styles.cell}>{row.deals}</td>
              <td style={styles.cell}>{egp(row.expected, currency)}</td>
              <td style={styles.cell}>{egp(row.collected, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <span style={styles.muted}>{t('العمولة بتيجي بعد الصفقة بأسابيع، فاللي اتحصّل في شهر أغلبه من صفقات شهور قبله.', 'Commission arrives weeks after a deal. Most payments come from deals agreed in earlier months.')}</span>
    </div>
  );
};

const Report = ({ report }: { report: MonthlyTarget }) => {
  const { t } = useOfficeLanguage();
  const currency = t('ج', 'EGP');
  const { plan, target } = report;
  // equal to the pace counts as on time
  const ahead = report.pace !== null && report.collected >= report.pace;
  return (
    <>
      <div data-testid="monthly-target-headline">
        {target === null ? (
          <>
            <span style={styles.headline}>{t('اتحصّل الشهر ده', 'Collected this month')} {egp(report.collected, currency)}</span>
            <div style={styles.muted}>
              {report.targetInvalid ? t('الهدف الشهري مكتوب غلط، اكتبه رقم بالجنيه', 'Enter the monthly target as a number in EGP') : t('مفيش هدف شهري', 'No monthly target')}{t('. حطه في إعدادات التطبيق: MONTHLY_TARGET', '. Set MONTHLY_TARGET in app settings.')}
            </div>
          </>
        ) : (
          <>
            <span style={styles.headline}>
              {t('اتحصّل', 'Collected')} {egp(report.collected, currency)} {t('من', 'of')} {egp(target, currency)} ({percent(report.collected / target)})
            </span>
            <div style={styles.muted}>
              {t('يوم', 'Day')} {report.day} {t('من', 'of')} {report.days}{t(': المفروض نكون وصلنا', '. Expected by today')} {egp(report.pace, currency)}
              {ahead ? t('، إحنا ماشيين صح', '. On track') : t('، إحنا ورا', '. Behind target')}
            </div>
          </>
        )}
      </div>
      <div style={styles.columns}>
        <div style={styles.column}>
          <span style={styles.heading}>
            {t('الشهر ده (', 'This month (')}<bdi>{report.month}</bdi>)
          </span>
          <Row id="deals" label={t('صفقات اتفقنا عليها', 'Deals agreed')} value={whole(report.deals)} />
          <Row id="agreed-expected" label={t('عمولتها المتوقعة', 'Expected commission')} value={egp(report.agreedExpected, currency)} />
          <Row id="booked" label={t('مكالمات اتحجز فيها معاد', 'Calls with a booking')} value={whole(report.booked)} />
          <Row id="decided" label={t('مكالمات اتحسمت', 'Decided calls')} value={whole(report.decided)} />
        </div>
        <div style={styles.column}>
          <span style={styles.heading}>{t('الهدف محتاج كل شهر', 'Monthly requirements')}</span>
          <Row id="deals-needed" label={plan.averageCommission === null ? t('صفقات', 'Deals') : t(`صفقات (متوسط العمولة ${egp(plan.averageCommission, currency)})`, `Deals (average commission ${egp(plan.averageCommission, currency)})`)} value={whole(plan.dealsNeeded)} />
          <Row id="booked-needed" label={plan.bookingsPerDeal === null ? t('مواعيد', 'Appointments') : t(`مواعيد (حوالي ${ratio(plan.bookingsPerDeal)} معاد لكل صفقة لحد دلوقتي)`, `Appointments (about ${ratio(plan.bookingsPerDeal)} per deal so far)`)} value={whole(plan.bookedNeeded)} />
          <Row id="decided-needed" label={plan.closeRate === null ? t('مكالمات تتحسم', 'Calls to decide') : t(`مكالمات تتحسم (نسبة القفل ${percent(plan.closeRate)})`, `Calls to decide (close rate ${percent(plan.closeRate)})`)} value={whole(plan.decidedNeeded)} />
        </div>
      </div>
      <MonthByMonth months={report.months} />
    </>
  );
};

const MonthlyTargetWidget = () => {
  const { dir, t } = useOfficeLanguage();
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [report, setReport] = useState<MonthlyTarget | null | undefined | 'failed'>(undefined);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    callRoute<{ report: MonthlyTarget | null }>('/monthly-target', {})
      .then((answer) => setReport(answer.report))
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `${t('مقدرتش أحمل الهدف الشهري', 'Could not load the monthly target')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, [t, revision]);

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="monthly-target">
      {report !== null && report !== undefined && (
        <button type="button" data-testid="monthly-target-refresh" onClick={() => { setReport(undefined); setRevision((value) => value + 1); }}>
          {t('تحديث الهدف الشهري', 'Refresh monthly target')}
        </button>
      )}
      {report === undefined ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {report === null ? <span style={styles.muted}>{t('الهدف الشهري مش متاح ليك', 'You do not have access to the monthly target')}</span> : null}
      {report === 'failed' ? <span style={styles.muted}>{t('مقدرتش أحمل الهدف الشهري، جرب تعمل refresh', 'Could not load the monthly target. Refresh the page.')}</span> : null}
      {typeof report === 'object' && report !== null ? <Report report={report} /> : null}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: MONTHLY_TARGET_FRONT_COMPONENT,
  name: 'monthly-target-front-component',
  description: 'الهدف الشهري: this month against the commission target, and the deals and calls it takes, on الفلوس',
  component: MonthlyTargetWidget,
});
