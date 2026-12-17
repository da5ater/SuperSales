import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { MONTHLY_TARGET_FRONT_COMPONENT } from 'src/ids';
import { type MonthlyTarget, type MonthRow } from 'src/jobs/monthly-target';

// الهدف الشهري on الفلوس: this month's commission against the target and the pace it needs by today, then the target
// worked back into deals, booked calls and decided calls, then شهر بشهر: the commission expected from each month's
// deals against what came in that month. Loads once; the numbers are as fresh as the page.

const styles = {
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  columns: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  column: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 280px' },
  heading: { fontWeight: 600, fontSize: 14 },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 13 },
  table: { borderCollapse: 'collapse', fontSize: 13, width: '100%' },
  cell: { padding: '4px 8px', textAlign: 'right', borderBottom: '1px solid #e5e7eb' },
  headCell: { padding: '4px 8px', textAlign: 'right', borderBottom: '1px solid #d1d5db', fontWeight: 600 },
} as const;

const egp = (value: number | null) => (value === null ? '-' : `${Math.round(value).toLocaleString('en-US')} ج`);
const whole = (value: number | null) => (value === null ? '-' : String(value));
const percent = (value: number | null) => (value === null ? '-' : `${Math.round(value * 100)}%`);
const ratio = (value: number | null) => (value === null ? '-' : String(Math.round(value * 10) / 10));

const Row = ({ id, label, value }: { id: string; label: string; value: string }) => (
  <div style={styles.row} data-testid={`monthly-target-${id}`}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
);

// Expected and collected sit side by side but are not one deal's before and after: commission comes in weeks
// after the deal, so a month's collected is mostly earlier months' deals. The note under the table says so.
const MonthByMonth = ({ months }: { months: MonthRow[] }) => (
  <div style={styles.column} data-testid="monthly-target-months">
    <span style={styles.heading}>شهر بشهر</span>
    <table style={styles.table}>
      <thead>
        <tr>
          <th style={styles.headCell}>الشهر</th>
          <th style={styles.headCell}>صفقات اتفقنا عليها</th>
          <th style={styles.headCell}>عمولتها المتوقعة</th>
          <th style={styles.headCell}>اتحصّل في الشهر</th>
        </tr>
      </thead>
      <tbody>
        {months.map((row) => (
          <tr key={row.month} data-testid={`monthly-target-month-${row.month}`}>
            <td style={styles.cell}>
              <bdi>{row.month}</bdi>
            </td>
            <td style={styles.cell}>{row.deals}</td>
            <td style={styles.cell}>{egp(row.expected)}</td>
            <td style={styles.cell}>{egp(row.collected)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <span style={styles.muted}>العمولة بتيجي بعد الصفقة بأسابيع، فاللي اتحصّل في شهر أغلبه من صفقات شهور قبله.</span>
  </div>
);

const Report = ({ report }: { report: MonthlyTarget }) => {
  const { plan, target } = report;
  // equal to the pace counts as on time
  const ahead = report.pace !== null && report.collected >= report.pace;
  return (
    <>
      <div data-testid="monthly-target-headline">
        {target === null ? (
          <>
            <span style={styles.headline}>اتحصّل الشهر ده {egp(report.collected)}</span>
            <div style={styles.muted}>
              {report.targetInvalid ? 'الهدف الشهري مكتوب غلط، اكتبه رقم بالجنيه' : 'مفيش هدف شهري'}. حطه في إعدادات التطبيق: MONTHLY_TARGET
            </div>
          </>
        ) : (
          <>
            <span style={styles.headline}>
              اتحصّل {egp(report.collected)} من {egp(target)} ({percent(report.collected / target)})
            </span>
            <div style={styles.muted}>
              يوم {report.day} من {report.days}: المفروض نكون وصلنا {egp(report.pace)}
              {ahead ? '، إحنا ماشيين صح' : '، إحنا ورا'}
            </div>
          </>
        )}
      </div>
      <div style={styles.columns}>
        <div style={styles.column}>
          <span style={styles.heading}>
            الشهر ده (<bdi>{report.month}</bdi>)
          </span>
          <Row id="deals" label="صفقات اتفقنا عليها" value={whole(report.deals)} />
          <Row id="agreed-expected" label="عمولتها المتوقعة" value={egp(report.agreedExpected)} />
          <Row id="booked" label="مكالمات اتحجز فيها معاد" value={whole(report.booked)} />
          <Row id="decided" label="مكالمات اتحسمت" value={whole(report.decided)} />
        </div>
        <div style={styles.column}>
          <span style={styles.heading}>الهدف محتاج كل شهر</span>
          <Row id="deals-needed" label={plan.averageCommission === null ? 'صفقات' : `صفقات (متوسط العمولة ${egp(plan.averageCommission)})`} value={whole(plan.dealsNeeded)} />
          <Row id="booked-needed" label={plan.bookingsPerDeal === null ? 'مواعيد' : `مواعيد (حوالي ${ratio(plan.bookingsPerDeal)} معاد لكل صفقة لحد دلوقتي)`} value={whole(plan.bookedNeeded)} />
          <Row id="decided-needed" label={plan.closeRate === null ? 'مكالمات تتحسم' : `مكالمات تتحسم (نسبة القفل ${percent(plan.closeRate)})`} value={whole(plan.decidedNeeded)} />
        </div>
      </div>
      <MonthByMonth months={report.months} />
    </>
  );
};

const MonthlyTargetWidget = () => {
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [report, setReport] = useState<MonthlyTarget | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ report: MonthlyTarget | null }>('/monthly-target', {})
      .then((answer) => setReport(answer.report))
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `مقدرتش أحمل الهدف الشهري: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, []);

  return (
    <div style={styles.root} dir="rtl" data-testid="monthly-target">
      {report === undefined ? <span style={styles.muted}>بحمّل...</span> : null}
      {report === null ? <span style={styles.muted}>الهدف الشهري مش متاح ليك</span> : null}
      {report === 'failed' ? <span style={styles.muted}>مقدرتش أحمل الهدف الشهري، جرب تعمل refresh</span> : null}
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
